#!/usr/bin/env node
/**
 * Download required ONNX models for speaker diarization
 * Run with: node scripts/download-models.js
 */

const https = require('https');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.join(__dirname, '..');
const MODELS_DIR = path.join(ROOT_DIR, 'resources', 'models');

const MODELS = [
  {
    name: 'pyannote-segmentation.onnx',
    url: 'https://huggingface.co/pyannote/segmentation-3.0/resolve/main/model.onnx',
    description: 'Speaker segmentation model (pyannote/segmentation-3.0)'
  },
  {
    name: 'pyannote-embedding.onnx',
    url: 'https://huggingface.co/pyannote/embedding/resolve/main/model.onnx',
    description: 'Speaker embedding model (pyannote/embedding)'
  }
];

const TESSERACT_DATA = [
  {
    name: 'eng.traineddata',
    url: 'https://github.com/tesseract-ocr/tessdata_best/raw/main/eng.traineddata',
    description: 'English trained data for Tesseract OCR'
  },
  {
    name: 'osd.traineddata',
    url: 'https://github.com/tesseract-ocr/tessdata_best/raw/main/osd.traineddata',
    description: 'Orientation and script detection for Tesseract'
  }
];

function downloadFile(url, destPath, description) {
  return new Promise((resolve, reject) => {
    console.log(`\n📥 Downloading ${description}...`);
    console.log(`   From: ${url}`);
    console.log(`   To: ${destPath}`);

    const file = fs.createWriteStream(destPath);
    
    const request = https.get(url, (response) => {
      if (response.statusCode === 302 || response.statusCode === 301) {
        // Follow redirect
        const redirectUrl = response.headers.location;
        console.log(`   Redirecting to: ${redirectUrl}`);
        downloadFile(redirectUrl, destPath, description).then(resolve).catch(reject);
        return;
      }
      
      if (response.statusCode !== 200) {
        reject(new Error(`HTTP ${response.statusCode}: ${response.statusMessage}`));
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
      reject(err);
    });

    file.on('error', (err) => {
      fs.unlink(destPath, () => {});
      reject(err);
    });
  });
}

async function main() {
  console.log('🚀 Downloading required models for InterviewClaudePilte...\n');

  // Create directories
  const modelsDir = path.join(__dirname, '..', 'resources', 'models');
  const tesseractDir = path.join(__dirname, '..', 'resources', 'tesseract');
  
  for (const dir of [modelsDir, tesseractDir]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      console.log(`📁 Created directory: ${dir}`);
    }
  }

  // Download ONNX models
  for (const model of MODELS) {
    const destPath = path.join(modelsDir, model.name);
    if (fs.existsSync(destPath)) {
      console.log(`\n⏭️  ${model.name} already exists, skipping...`);
      continue;
    }
    
    try {
      await downloadFile(model.url, destPath, model.description);
    } catch (error) {
      console.error(`❌ Failed to download ${model.name}: ${error.message}`);
      console.log('   You may need to download manually from Hugging Face');
    }
  }

  // Download Tesseract data
  for (const data of TESSERACT_DATA) {
    const destPath = path.join(tesseractDir, data.name);
    if (fs.existsSync(destPath)) {
      console.log(`\n⏭️  ${data.name} already exists, skipping...`);
      continue;
    }
    
    try {
      await downloadFile(data.url, destPath, data.description);
    } catch (error) {
      console.error(`❌ Failed to download ${data.name}: ${error.message}`);
      console.log('   You may need to download manually from GitHub');
    }
  }

  console.log('\n🎉 Model download complete!');
  console.log(`\n📁 Models saved to:`);
  console.log(`   ${modelsDir}`);
  console.log(`   ${tesseractDir}`);
  console.log('\n📝 Note: You may need to convert PyTorch models to ONNX format.');
  console.log('   See: https://github.com/pyannote/pyannote-audio');
}

main().catch(console.error);