#!/usr/bin/env node
/**
 * Build script for native addons
 * Run with: node scripts/build-native.js
 */

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.join(__dirname, '..');
const NATIVE_DIR = path.join(ROOT_DIR, 'native');

function runCommand(cmd, cwd) {
  console.log(`\n🔧 Running: ${cmd}`);
  console.log(`   in: ${cwd}`);
  try {
    execSync(cmd, { cwd, stdio: 'inherit', encoding: 'utf8' });
    console.log('✅ Success\n');
    return true;
  } catch (error) {
    console.error(`❌ Failed: ${error.message}`);
    return false;
  }
}

function buildAddon(addonName) {
  const addonDir = path.join(NATIVE_DIR, addonName);
  const buildDir = path.join(addonDir, 'build');
  
  if (!fs.existsSync(addonDir)) {
    console.log(`\n⚠️  Addon directory not found: ${addonDir}`);
    return false;
  }

  console.log(`\n📦 Building ${addonName}...`);

  // Create build directory
  if (!fs.existsSync(buildDir)) {
    fs.mkdirSync(buildDir, { recursive: true });
  }

  // Configure with cmake-js
  if (!runCommand('cmake-js configure', addonDir)) return false;
  
  // Build
  if (!runCommand('cmake-js compile', addonDir)) return false;

  // Copy built addon to resources
  const outputDir = path.join(ROOT_DIR, 'resources', 'native');
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const builtAddon = path.join(buildDir, 'Release', `${addonName}.node`);
  const targetPath = path.join(outputDir, `${addonName}.node`);
  
  if (fs.existsSync(builtAddon)) {
    fs.copyFileSync(builtAddon, targetPath);
    console.log(`📋 Copied ${addonName}.node to resources/native/`);
  } else {
    console.warn(`⚠️  Built addon not found at ${builtAddon}`);
  }

  return true;
}

function main() {
  console.log('🚀 Building native addons for InterviewClaudePilte...\n');

  const addons = ['stealth', 'wasapi'];
  let allSuccess = true;

  for (const addon of addons) {
    if (!buildAddon(addon)) {
      console.error(`\n❌ Failed to build ${addon}`);
      allSuccess = false;
    }
  }

  if (allSuccess) {
    console.log('\n🎉 All native addons built successfully!');
    console.log('📁 Addons copied to resources/native/');
  } else {
    console.error('\n❌ Some addons failed to build');
    process.exit(1);
  }
}

main();