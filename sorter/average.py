"""python average.py <weights.pt>... : averages the weights (a name given twice counts twice), then writes src/lib/sorter/model.bin and data/py-preds.jsonl from it.
The shipped model: python average.py data/run1.pt data/run1.pt data/best-round1.pt"""
import json, sys, torch
from train import Net, export, load, predict

ws = [torch.load(p, map_location='cpu') for p in sys.argv[1:]]
net = Net()
net.load_state_dict({k: sum(w[k] for w in ws) / len(ws) for k in ws[0]})
torch.save(net.state_dict(), 'data/final.pt')
export(net, '../src/lib/sorter/model.bin')
with open('data/py-preds.jsonl', 'w') as f:
    for k, (y, e) in predict(net, load('data/gen/val.jsonl') + load('data/gen/valpics.jsonl'), 'cpu').items(): f.write(json.dumps({'id': k, 'y': y, 'end': e}) + '\n')
