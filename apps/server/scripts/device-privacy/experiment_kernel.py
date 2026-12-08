"""Sensor study, executable unchanged as a Jupyter cell after DATA and SETTINGS are set."""
from collections import Counter
from hashlib import sha256
import csv
import io
import json
import math
import random
import statistics


def evaluate(rows, indexes, test):
    """Fit scaler and centroids only on training rows. Both models use identical tests."""
    train = [rows[i] for i in indexes]
    columns = list(zip(*(row[1:4] for row in train)))
    center = [statistics.mean(col) for col in columns]
    scale = [statistics.pstdev(col) or 1 for col in columns]
    def norm(row):
        return tuple((v - m) / s for v,m,s in zip(row[1:4], center, scale))
    points = [(norm(row), row[-1], row[0]) for row in train]
    means = [tuple(map(statistics.mean,zip(*(x for x,y,_ in points if y==label)))) for label in [0,1]]
    def distance(x,z): return sum((a-b)**2 for a,b in zip(x,z))
    matrices = {name: [0,0,0,0] for name in ('centroid','knn','always_normal')}
    for row in test:
        x=norm(row)
        predictions = [int(distance(x,means[1]) < distance(x,means[0])),
                       int(sum(y for _,y in sorted((distance(x,z),y) for z,y,_ in points)[:5])>=3),0]
        for name, predicted in zip(matrices, predictions):
            matrices[name][2*row[-1]+predicted]+=1
    return matrices


def f1(matrix):
    _,fp,fn,tp=matrix
    return 2*tp/(2*tp+fp+fn) if 2*tp+fp+fn else None


def study(csv_text, settings):
    data=list(csv.DictReader(io.StringIO(csv_text)))
    def source(part):
        return [(r['sample'],float(r['x']),float(r['y']),float(r['z']),int(r['anomaly'])) for r in data if r['batch']==part]
    rows,external=source('development'),source('validation')
    repetitions=[]
    for seed in [42,11,22,33,44]:
        by_label=[[i for i,r in enumerate(rows) if r[-1]==label] for label in [0,1]]
        rng=random.Random(seed)
        for indices in by_label:rng.shuffle(indices)
        fit=[i for ix in by_label for i in ix[:int(.8*len(ix))]]
        hold=[i for ix in by_label for i in ix[int(.8*len(ix)):]]
        repetitions.append({'seed':seed,'n_train':len(fit),'n_test':len(hold),
                            'counts':evaluate(rows,fit,[rows[i] for i in hold])})
    independent=evaluate(rows,range(len(rows)),external) if external else None
    return {'inputSha256':sha256(csv_text.encode()).hexdigest(),'splits':repetitions,'validation':independent,
            'meanF1':{m:round(statistics.mean(f1(run['counts'][m]) for run in repetitions),6) for m in ('centroid','knn')},
            'positiveClass':'anomaly','validationCostWeights':settings['weights'],'confusionOrder':['TN','FP','FN','TP']}
