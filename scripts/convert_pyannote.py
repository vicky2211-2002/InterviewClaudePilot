#!/usr/bin/env python
import sys
import traceback

try:
    from pyannote.audio import Model
    import torch
    sys.stdout.write('Imports OK\n')
    sys.stdout.flush()

    sys.stdout.write('Loading segmentation-3.0...\n')
    sys.stdout.flush()
    seg = Model.from_pretrained('pyannote/segmentation-3.0')
    sys.stdout.write('Loaded segmentation\n')
    sys.stdout.flush()

    dummy = torch.randn(1, 1, 16000)
    torch.onnx.export(seg, dummy, 'C:/Users/Shivani Babar/interviewclaudepilte/resources/models/pyannote-segmentation.onnx', 
                      input_names=['input'], output_names=['output'], opset_version=14)
    sys.stdout.write('Done segmentation\n')
    sys.stdout.flush()

    sys.stdout.write('Loading embedding...\n')
    sys.stdout.flush()
    emb = Model.from_pretrained('pyannote/embedding')
    torch.onnx.export(emb, dummy, 'C:/Users/Shivani Babar/interviewclaudepilte/resources/models/pyannote-embedding.onnx',
                      input_names=['input'], output_names=['output'], opset_version=14)
    sys.stdout.write('Done embedding\n')
    sys.stdout.flush()

except Exception as e:
    sys.stdout.write(f'Error: {e}\n')
    sys.stdout.flush()
    traceback.print_exc()