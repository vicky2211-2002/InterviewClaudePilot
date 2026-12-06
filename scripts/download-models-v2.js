#!/usr/bin/env node
/**
 * Enhanced model downloader with authentication support
 * Run with: node scripts/download-models-v2.js
 */

const https = require('https');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT_DIR = path.join(__dirname, '..');
const MODELS_DIR = path.join(ROOT_DIR, 'resources', 'models');
const TESSERACT_DIR = path.join(ROOT_DIR, 'resources', 'tesseract');

const MODELS = [
  {
    name: 'pyannote-segmentation.onnx',
    url: 'https://huggingface.co/pyannote/segmentation-3.0/resolve/main/model.onnx',
    altUrl: 'https://huggingface.co/pyannote/segmentation/resolve/main/model.onnx',
    description: 'Speaker segmentation model (pyannote/segmentation-3.0)',
    requiresAuth: true,
    hfRepo: 'pyannote/segmentation-3.0',
  },
  {
    name: 'pyannote-embedding.onnx',
    url: 'https://huggingface.co/pyannote/embedding/resolve/main/model.onnx',
    altUrl: 'https://huggingface.co/pyannote/wespeaker-voxceleb-resnet34-LM/resolve/main/model.onnx',
    description: 'Speaker embedding model (pyannote/embedding)',
    requiresAuth: true,
    hfRepo: 'pyannote/embedding',
  }
];

const TESSERACT_DATA = [
  {
    name: 'eng.traineddata',
    url: 'https://github.com/tesseract-ocr/tessdata_best/raw/main/eng.traineddata',
    altUrl: 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_best/main/eng.traineddata',
    description: 'English trained data for Tesseract OCR',
  },
  {
    name: 'osd.traineddata',
    url: 'https://github.com/tesseract-ocr/tessdata_best/raw/main/osd.traineddata',
    altUrl: 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_best/main/osd.traineddata',
    description: 'Orientation and script detection for Tesseract',
  },
  {
    name: 'deu.traineddata',
    url: 'https://github.com/tesseract-ocr/tessdata_best/raw/main/deu.traineddata',
    altUrl: 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_best/main/deu.traineddata',
    description: 'German trained data for Tesseract OCR',
  },
  {
    name: 'fra.traineddata',
    url: 'https://github.com/tesseract-ocr/tessdata_best/raw/main/fra.traineddata',
    altUrl: 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_best/main/fra.traineddata',
    description: 'French trained data for Tesseract OCR',
  },
  {
    name: 'spa.traineddata',
    url: 'https://github.com/tesseract-ocr/tessdata_best/raw/main/spa.traineddata',
    altUrl: 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_best/main/spa.traineddata',
    description: 'Spanish trained data for Tesseract OCR',
  }
];

function downloadFile(url, destPath, description, altUrl = null) {
  return new Promise((resolve, reject) => {
    console.log(`\n📥 Downloading ${description}...`);
    console.log(`   From: ${url}`);
    console.log(`   To: ${destPath}`);

    const file = fs.createWriteStream(destPath);
    
    const request = https.get(url, (response) => {
      if (response.statusCode === 302 || response.statusCode === 301) {
        const redirectUrl = response.headers.location;
        console.log(`   Redirecting to: ${redirectUrl}`);
        file.close();
        fs.unlink(destPath, () => {});
        downloadFile(redirectUrl, destPath, description).then(resolve).catch(reject);
        return;
      }
      
      if (response.statusCode === 401 || response.statusCode === 403) {
        file.close();
        fs.unlink(destPath, () => {});
        if (altUrl) {
          console.log(`   ⚠️  Auth required, trying alternative URL...`);
          downloadFile(altUrl, destPath, description).then(resolve).catch(reject);
        } else {
          reject(new Error(`HTTP ${response.statusCode}: Authentication required for ${description}`));
        }
        return;
      }
      
      if (response.statusCode !== 200) {
        file.close();
        fs.unlink(destPath, () => {});
        if (altUrl) {
          console.log(`   ⚠️  HTTP ${response.statusCode}, trying alternative URL...`);
          downloadFile(altUrl, destPath, description).then(resolve).catch(reject);
        } else {
          reject(new Error(`HTTP ${response.statusCode}: ${response.statusMessage}`));
        }
        return;
      }

      const totalSize = parseInt(response.headers['content-length'] || '0', 10);
      let downloaded = 0;
      let lastPercent = -1;

      response.on('data', (chunk) => {
        downloaded += chunk.length;
        if (totalSize > 0) {
          const percent = Math.round((downloaded / totalSize) * 100);
          if (percent !== lastPercent && percent % 10 === 0) {
            console.log(`   Progress: ${percent}%`);
            lastPercent = percent;
          }
        }
      });

      response.pipe(file);

      file.on('finish', () => {
        file.close();
        console.log(`✅ Downloaded ${description}`);
        resolve();
      });
    });

    request.on('error', (err) => {
      fs.unlink(destPath, () => {});
      if (altUrl) {
        console.log(`   ⚠️  Primary URL failed, trying alternative...`);
        downloadFile(altUrl, destPath, description).then(resolve).catch(reject);
      } else {
        reject(err);
      }
    });

    file.on('error', (err) => {
      fs.unlink(destPath, () => {});
      reject(err);
    });
  });
}

async function tryConvertPyannoteModels() {
  console.log('\n🔄 Checking if pyannote models can be converted to ONNX...');
  
  try {
    // Check if python is available
    execSync('python --version', { stdio: 'ignore' });
    
    // Check if pyannote is installable
    console.log('   Checking if pyannote.audio can be installed...');
    execSync('pip show pyannote.audio', { stdio: 'ignore' });
    console.log('   ✅ pyannote.audio already installed');
    
    // Try to convert
    console.log('   Attempting to convert pyannote models to ONNX...');
    const script = `
import torch
from pyannote.audio import Model
import torch.onnx

# Load models
segmentation = Model.from_pretrained("pyannote/segmentation-3.0")
embedding = Model.from_pretrained("pyannote/embedding")

# Export to ONNX
dummy_input = torch.randn(1, 1, 16000)
torch.onnx.export(segmentation, dummy_input, "pyannote-segmentation.onnx", 
                  input_names=['input'], output_names=['output'], opset_version=11)
torch.onnx.export(embedding, dummy_input, "pyannote-embedding.onnx",
                  input_names=['input'], output_names=['output'], opset_version=11)
print("Models converted successfully!")
`;
    
    const scriptPath = path.join(__dirname, '..', 'convert_models.py');
    fs.writeFileSync(scriptPath, script);
    
    try {
      execSync(`python ${scriptPath}`, { stdio: 'inherit', timeout: 300000 });
      console.log('   ✅ Models converted to ONNX successfully!');
      
      // Move to models directory
      const modelsDir = path.join(__dirname, '..', 'resources', 'models');
      for (const model of ['pyannote-segmentation.onnx', 'pyannote-embedding.onnx']) {
        if (fs.existsSync(model)) {
          fs.copyFileSync(model, path.join(__dirname, '..', 'resources', 'models', model));
          fs.unlinkSync(model);
          console.log(`   📋 Moved ${model} to resources/models/`);
        }
      }
      return true;
    } catch (e) {
      console.log(`   ⚠️  Auto-conversion failed: ${e.message}`);
      return false;
    }
  } catch (e) {
    console.log('   ⚠️  Python/pyannote not available for auto-conversion');
    return false;
  }
}

async function downloadFile(url, destPath, description, altUrl = null) {
  return new Promise((resolve, reject) => {
    console.log(`\n📥 Downloading ${description}...`);
    console.log(`   From: ${url}`);
    console.log(`   To: ${destPath}`);

    const file = fs.createWriteStream(destPath);
    
    const request = https.get(url, (response) => {
      if (response.statusCode === 302 || response.statusCode === 301) {
        const redirectUrl = response.headers.location;
        console.log(`   Redirecting to: ${redirectUrl}`);
        file.close();
        fs.unlink(destPath, () => {});
        downloadFile(redirectUrl, destPath, description).then(resolve).catch(reject);
        return;
      }
      
      if (response.statusCode === 401 || response.statusCode === 403) {
        file.close();
        fs.unlink(destPath, () => {});
        if (altUrl) {
          console.log(`   ⚠️  Auth required, trying alternative URL...`);
          downloadFile(altUrl, destPath, description).then(resolve).catch(reject);
        } else {
          reject(new Error(`HTTP ${response.statusCode}: Authentication required for ${description}`));
        }
        return;
      }
      
      if (response.statusCode !== 200) {
        file.close();
        fs.unlink(destPath, () => {});
        if (altUrl) {
          console.log(`   ⚠️  HTTP ${response.statusCode}, trying alternative URL...`);
          downloadFile(altUrl, destPath, description).then(resolve).catch(reject);
        } else {
          reject(new Error(`HTTP ${response.statusCode}: ${response.statusMessage}`));
        }
        return;
      }

      const totalSize = parseInt(response.headers['content-length'] || '0', 10);
      let downloaded = 0;
      let lastPercent = -1;

      response.on('data', (chunk) => {
        downloaded += chunk.length;
        if (totalSize > 0) {
          const percent = Math.round((downloaded / totalSize) * 100);
          if (percent !== lastPercent && percent % 10 === 0) {
            console.log(`   Progress: ${percent}%`);
            lastPercent = percent;
          }
        }
      });

      response.pipe(file);

      file.on('finish', () => {
        file.close();
        console.log(`✅ Downloaded ${description}`);
        resolve();
      });
    });

    request.on('error', (err) => {
      fs.unlink(destPath, () => {});
      if (altUrl) {
        console.log(`   ⚠️  Primary URL failed, trying alternative...`);
        downloadFile(altUrl, destPath, description).then(resolve).catch(reject);
      } else {
        reject(err);
      }
    });

    file.on('error', (err) => {
      fs.unlink(destPath, () => {});
      reject(err);
    });
  });
}

async function downloadModels() {
  console.log('🚀 Downloading required models for InterviewClaudePilte...\n');

  // Create directories
  for (const dir of [MODELS_DIR, TESSERACT_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      console.log(`📁 Created directory: ${dir}`);
    }
  }

  // Try auto-conversion of pyannote models first
  const converted = await tryConvertPyannoteModels();
  
  // Download Tesseract data
  for (const data of TESSERACT_DATA) {
    const destPath = path.join(TESSERACT_DIR, data.name);
    if (fs.existsSync(destPath)) {
      console.log(`\n⏭️  ${data.name} already exists, skipping...`);
      continue;
    }
    
    try {
      await downloadFile(data.url, destPath, data.description, data.altUrl);
    } catch (error) {
      console.error(`❌ Failed to download ${data.name}: ${error.message}`);
    }
  }

  // Download pyannote models (may require auth)
  for (const model of MODELS) {
    const destPath = path.join(MODELS_DIR, model.name);
    if (fs.existsSync(destPath)) {
      console.log(`\n⏭️  ${model.name} already exists, skipping...`);
      continue;
    }
    
    try {
      await downloadFile(model.url, destPath, model.description, model.altUrl);
    } catch (error) {
      console.error(`❌ Failed to download ${model.name}: ${error.message}`);
      console.log(`   💡 Manual download required: https://huggingface.co/${model.hfRepo}`);
    }
  }

  console.log('\n🎉 Model download process complete!');
  console.log(`\n📁 Models saved to:`);
  console.log(`   ${MODELS_DIR}`);
  console.log(`   ${TESSERACT_DIR}`);
  
  // List what we have
  console.log('\n📋 Available models:');
  for (const dir of [MODELS_DIR, TESSERACT_DIR]) {
    if (fs.existsSync(dir)) {
      const files = fs.readdirSync(dir);
      for (const file of files) {
        const stats = fs.statSync(path.join(dir, file));
        const sizeMB = (stats.size / 1024 / 1024).toFixed(1);
        console.log(`   ${file} (${sizeMB} MB)`);
      }
    }
  }
}

// Run if executed directly
if (require.main === module) {
  downloadModels().catch(console.error);
}