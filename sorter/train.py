"""python train.py <minutes> [device] [start weights] [peak rate] : trains on data/gen, keeps the best by validation, writes src/lib/sorter/model.bin (8-bit) and data/py-preds.jsonl from it."""
import json, random, sys, time, re, glob, math, struct
import numpy as np, torch, torch.nn as nn, torch.nn.functional as F

EXTRA = '’‘“”–—•·×−…'
def code(c):
    n = ord(c)
    if n < 128: return n
    i = EXTRA.find(c)
    return 128 + i if i >= 0 else 141

def block(x):
    items = x['items']
    lens = [len(i['t']) for i in items]; mx = max([1] + lens)
    chars, feats = [], []
    for k, (i, n) in enumerate(zip(items, lens)):
        t = i['t']
        chars.append(bytes(code(c) for c in (t[:96] + t[-32:] if n > 128 else t)))
        letters = re.sub('[^A-Za-z]', '', t)
        feats.append([n / mx, min(n, 200) / 100, i['blank'], 1 if re.match('[A-Z]', t) else 0, len(re.sub('[^A-Z]', '', letters)) / max(1, len(letters)),
                      len(re.sub('[^0-9]', '', t)) / max(1, n), 1 if re.search(r'[.!?]$', t) else 0, 1 if t.endswith(':') else 0, min(len(re.split(r'\s+', t)), 40) / 20,
                      1 if k == 0 else 0, k / len(items)])
    y = torch.tensor([i.get('y', 9) for i in items])
    end = torch.tensor([min(i['end'], 100, n) - 1 if i.get('end') else -1 for i, n in zip(items, lens)])
    total = torch.tensor([min(n, 100) for n in lens])
    return chars, torch.tensor(feats, dtype=torch.float32), y, end, total, x['id']

def load(path):
    return [block(json.loads(l)) for l in open(path) if l.strip() and '"items":[]' not in l]

class Net(nn.Module):
    def __init__(s):
        super().__init__()
        s.emb = nn.Embedding(144, 24, padding_idx=0)
        s.c1 = nn.Conv1d(24, 48, 5, padding=2); s.c2 = nn.Conv1d(48, 48, 5, padding=2)
        s.proj = nn.Linear(48 * 4 + 11, 96)
        # two layers each way as four one-way GRUs: reversing within each block's own length needs no packing, which mps is slow at
        s.f0, s.b0 = nn.GRU(96, 128, batch_first=True), nn.GRU(96, 128, batch_first=True)
        s.f1, s.b1 = nn.GRU(256, 128, batch_first=True), nn.GRU(256, 128, batch_first=True)
        s.drop = nn.Dropout(0.2)
        s.label = nn.Linear(256, 10)
        s.ctx = nn.Linear(256, 32)
        s.n1 = nn.Conv1d(80, 32, 5, padding=2); s.n2 = nn.Conv1d(32, 32, 5, padding=4, dilation=2); s.n3 = nn.Conv1d(32, 32, 5, padding=8, dilation=4)
        s.end = nn.Linear(32, 1)

    def forward(s, batch, dev, pick=None):
        chars = [c for b in batch for c in b[0]]
        n = np.array([len(c) for c in chars])
        # lines go through the convolutions in groups of like length, so little time is spent on padding
        L = torch.from_numpy(n).to(dev)
        keep = torch.zeros((len(chars), 100, 48), device=dev)
        pooled = torch.zeros((len(chars), 192), device=dev)
        for lo, hi in ((0, 24), (24, 48), (48, 72), (72, 128)):
            at = np.nonzero((n > lo) & (n <= hi))[0]
            if not len(at): continue
            count = -(-len(at) // 128) * 128   # a few fixed shapes, which mps needs to be quick
            a = np.zeros((count, hi), np.int64)
            for k, j in enumerate(at): a[k, :n[j]] = np.frombuffer(chars[j], np.uint8)
            l = np.ones(count, np.int64); l[:len(at)] = n[at]
            a = torch.from_numpy(a).to(dev); l = torch.from_numpy(l).to(dev)
            mask = (torch.arange(hi, device=dev)[None, :] < l[:, None])[:, None, :]
            x = F.relu(s.c1(s.emb(a).transpose(1, 2))) * mask
            x = F.relu(s.c2(x)) * mask
            last = x.gather(2, (l - 1)[:, None, None].expand(-1, x.shape[1], 1))[:, :, 0]
            p = torch.cat([x.amax(2), x.sum(2) / l[:, None], x[:, :, 0], last], 1)
            where = torch.from_numpy(at).to(dev)
            pooled = pooled.index_copy(0, where, p[:len(at)])
            keep = keep.index_copy(0, where, F.pad(x[:len(at), :, :100].transpose(1, 2), (0, 0, 0, max(0, 100 - hi))))
        v = torch.cat([pooled, torch.cat([b[1] for b in batch]).to(dev)], 1)
        v = F.relu(s.proj(v))
        counts = [len(b[0]) for b in batch]
        S = -(-max(counts) // 32) * 32
        where = torch.from_numpy(np.concatenate([np.arange(c) + k * S for k, c in enumerate(counts)])).to(dev)
        back = torch.from_numpy(np.concatenate([np.arange(c)[::-1] + k * S for k, c in enumerate(counts)]).copy()).to(dev)
        def both(f, b, rows_):
            def run(gru, at):
                seq = torch.zeros((len(counts) * S, rows_.shape[1]), device=dev).index_copy(0, at, rows_)
                return gru(seq.view(len(counts), S, -1))[0].reshape(len(counts) * S, -1).index_select(0, at)
            return torch.cat([run(f, where), run(b, back)], 1)
        ctx = both(s.f1, s.b1, s.drop(both(s.f0, s.b0, v)))
        logits = s.label(ctx)
        # the name head runs on start lines only: the true ones in training, the predicted ones when reading
        rows = (torch.cat([b[3] for b in batch]).to(dev) >= 0 if pick is None else logits.argmax(1) < 6).nonzero()[:, 0]
        ends = None
        if len(rows):
            total = torch.cat([b[4] for b in batch]).to(dev)[rows]
            count = len(rows)
            rows_ = torch.cat([rows, rows.new_zeros(-count % 64)])
            h = torch.cat([keep[rows_], s.ctx(ctx[rows_])[:, None, :].expand(-1, 100, -1)], 2).transpose(1, 2)
            inside = (torch.arange(100, device=dev)[None, :] < torch.cat([total, total.new_ones(-count % 64)])[:, None])[:, None, :]
            h = h * inside
            for c in (s.n1, s.n2, s.n3): h = F.relu(c(h)) * inside
            ends = s.end(h.transpose(1, 2))[:count, :, 0].masked_fill(torch.arange(100, device=dev)[None, :] >= total[:, None], -1e4)
        return logits, rows, ends

def batches(data, size, shuffle):
    order = list(range(len(data)))
    if shuffle:
        random.shuffle(order)
        order.sort(key=lambda i: len(data[i][0]) // 8 + random.random())  # blocks of like length together
    groups = [[data[i] for i in order[k:k + size]] for k in range(0, len(order), size)]
    if shuffle: random.shuffle(groups)
    return groups

@torch.no_grad()
def predict(net, data, dev):
    net.eval(); out = {}
    for b in batches(data, 32, False):
        logits, rows, ends = net(b, dev, pick=True)
        y = logits.argmax(1).cpu(); e = torch.zeros_like(y)
        if ends is not None: e[rows.cpu()] = ends.argmax(1).cpu() + 1
        at = 0
        for x in b:
            n = len(x[0]); out[x[5]] = (y[at:at + n].tolist(), e[at:at + n].tolist()); at += n
    return out

def evaluate(net, data, dev):
    p = predict(net, data, dev); lines = ok = blocks = 0; names = nok = 0
    for x in data:
        y, e = p[x[5]]; want, end = x[2].tolist(), x[3].tolist()
        good = True
        for a, b, c, d in zip(y, want, e, end):
            lines += 1; ok += a == b; good &= a == b
            if b < 6 and d >= 0: names += 1; nok += c == d + 1; good &= c == d + 1
        blocks += good
    return ok / lines, nok / max(1, names), blocks / len(data)

def export(net, path):
    head, body = [], []
    for name, t in net.state_dict().items():
        a = t.cpu().numpy().astype(np.float32)
        q = a.ndim > 1
        head.append({'name': name, 'shape': list(a.shape), 'q': q})
        if q:
            flat = a.reshape(a.shape[0], -1)
            scale = np.maximum(np.abs(flat).max(1), 1e-8) / 127
            v = np.round(flat / scale[:, None]).astype(np.int8)
            body += [scale.astype('<f4').tobytes(), v.tobytes()]
            t.copy_(torch.from_numpy((v.astype(np.float32) * scale.astype(np.float32)[:, None]).reshape(a.shape)))
        else: body.append(a.astype('<f4').tobytes())
    h = json.dumps(head).encode()
    open(path, 'wb').write(struct.pack('<I', len(h)) + h + b''.join(body))

if __name__ == '__main__':
    random.seed(1); torch.manual_seed(1); torch.set_num_threads(6)
    minutes = float(sys.argv[1]); dev = sys.argv[2] if len(sys.argv) > 2 else 'mps'
    train = [b for p in sorted(glob.glob('data/gen/train-*.jsonl')) for b in load(p)]
    pics = load('data/gen/pics.jsonl')
    val, vp = load('data/gen/val.jsonl'), load('data/gen/valpics.jsonl')
    train += pics * 10
    print('train', len(train), 'pics', len(pics), 'val', len(val), len(vp), flush=True)
    net = Net().to(dev)
    if len(sys.argv) > 3: net.load_state_dict(torch.load(sys.argv[3], map_location=dev))
    rate = float(sys.argv[4]) if len(sys.argv) > 4 else 4e-3
    print('parameters', sum(p.numel() for p in net.parameters()), flush=True)
    opt = torch.optim.AdamW(net.parameters(), lr=rate, weight_decay=0.01)
    best, start, step, checked, tot, seen = -1, time.time(), 0, 0, 0, 0
    bs = []
    while True:
        if not bs: bs = batches(train, 80, True)
        b = bs.pop()
        done = (time.time() - start) / (minutes * 60)   # the schedule follows the clock, so a run always ends annealed
        for g in opt.param_groups: g['lr'] = rate * min(1, (step + 1) / 100) * (0.02 + 0.98 * (1 + math.cos(math.pi * min(1, done))) / 2)
        net.train()
        logits, rows, ends = net(b, dev)
        y = torch.cat([x[2] for x in b]).to(dev)
        loss = F.cross_entropy(logits, y)
        if ends is not None: loss = loss + 0.5 * F.cross_entropy(ends, torch.cat([x[3] for x in b]).to(dev)[rows])
        opt.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(net.parameters(), 1.0); opt.step()
        step += 1; tot += loss.item(); seen += len(b)
        if done - checked > 0.16 or done >= 1:
            checked = done
            a, b_ = evaluate(net, val, dev), evaluate(net, vp, dev)
            print(f'step {step} blocks {seen} loss {tot/step:.4f} last {loss.item():.4f} val line {a[0]:.4f} name {a[1]:.4f} block {a[2]:.4f} | pictures line {b_[0]:.4f} name {b_[1]:.4f} block {b_[2]:.4f} | {time.time()-start:.0f}s', flush=True)
            torch.save(net.state_dict(), 'data/last.pt')
            if a[2] + b_[2] > best: best = a[2] + b_[2]; torch.save(net.state_dict(), 'data/best.pt')
            if done >= 1: break
    net.load_state_dict(torch.load('data/best.pt'))
    export(net, '../src/lib/sorter/model.bin')
    net.to('cpu')
    print('quantised val', evaluate(net, val, 'cpu'), 'pictures', evaluate(net, vp, 'cpu'))
    with open('data/py-preds.jsonl', 'w') as f:
        for k, (y, e) in predict(net, val + vp, 'cpu').items(): f.write(json.dumps({'id': k, 'y': y, 'end': e}) + '\n')
