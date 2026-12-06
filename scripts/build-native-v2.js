#!/usr/bin/env node
/**
 * Enhanced build script for native addons with fallback support
 * Run with: node scripts/build-native-v2.js
 */

const { execSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.join(__dirname, '..');
const NATIVE_DIR = path.join(__dirname, '..', 'native');
const RESOURCES_NATIVE_DIR = path.join(ROOT_DIR, 'resources', 'native');

function runCommand(cmd, cwd, options = {}) {
  console.log(`\n🔧 Running: ${cmd}`);
  console.log(`   in: ${cwd}`);
  try {
    execSync(cmd, { 
      cwd, 
      stdio: 'inherit', 
      encoding: 'utf8',
      ...options
    });
    console.log('✅ Success\n');
    return true;
  } catch (error) {
    console.error(`❌ Failed: ${error.message}`);
    return false;
  }
}

function checkVisualStudio() {
  console.log('\n🔍 Checking Visual Studio installation...');
  
  // Check for VS installation
  const vsPaths = [
    'C:\\Program Files\\Microsoft Visual Studio\\18\\Community',
    'C:\\Program Files\\Microsoft Visual Studio\\18\\Professional',
    'C:\\Program Files\\Microsoft Visual Studio\\18\\Enterprise',
    'C:\\Program Files\\Microsoft Visual Studio\\2022\\Community',
    'C:\\Program Files\\Microsoft Visual Studio\\2022\\Professional',
    'C:\\Program Files\\Microsoft Visual Studio\\2022\\Enterprise',
    'C:\\Program Files\\Microsoft Visual Studio\\2019\\Community',
    'C:\\Program Files\\Microsoft Visual Studio\\2019\\Professional',
    'C:\\Program Files\\Microsoft Visual Studio\\2019\\Enterprise',
  ];
  
  for (const vsPath of vsPaths) {
    if (fs.existsSync(path.join(vsPath, 'VC', 'Auxiliary', 'Build', 'vcvarsall.bat'))) {
      console.log(`✅ Found Visual Studio at: ${vsPath}`);
      return vsPath;
    }
  }
  
  console.warn('⚠️  Visual Studio with C++ workload not found!');
  console.log('   Please install Visual Studio 2019/2022 with "Desktop development with C++" workload');
  console.log('   Download: https://visualstudio.microsoft.com/downloads/');
  return null;
}

function buildAddon(addonName, vsPath) {
  const addonDir = path.join(NATIVE_DIR, addonName);
  const buildDir = path.join(addonDir, 'build');
  
  if (!fs.existsSync(addonDir)) {
    console.log(`\n⚠️  Addon directory not found: ${addonDir}`);
    return false;
  }
  
  if (!fs.existsSync(path.join(addonDir, 'CMakeLists.txt'))) {
    console.log(`\n⚠️  CMakeLists.txt not found in ${addonDir}`);
    return false;
  }
  
  console.log(`\n📦 Building ${addonName}...`);
  
  // Create build directory
  if (!fs.existsSync(buildDir)) {
    fs.mkdirSync(buildDir, { recursive: true });
  }
  
  // Try cmake-js first
  try {
    console.log('   Trying cmake-js...');
    execSync(`cmake-js configure`, { cwd: addonDir, stdio: 'inherit' });
    execSync(`cmake-js compile`, { cwd: addonDir, stdio: 'inherit' });
    console.log('   ✅ cmake-js build succeeded');
  } catch (e) {
    console.warn('   ⚠️  cmake-js failed, trying node-gyp...');
    try {
      execSync('node-gyp configure build', { 
        cwd: addonDir, 
        stdio: 'inherit',
        env: { ...process.env, MSVS_VERSION: '2022' }
      });
      console.log('   ✅ node-gyp build succeeded');
    } catch (e2) {
      console.error(`   ❌ Both cmake-js and node-gyp failed`);
      return false;
    }
  }
  
  // Copy built addon to resources
  const outputDir = path.join(ROOT_DIR, 'resources', 'native');
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }
  
  const possiblePaths = [
    path.join(addonDir, 'build', 'Release', `${path.basename(NATIVE_DIR)}.node`),
    path.join(addonDir, 'build', 'Release', 'stealth.node'),
    path.join(addonDir, 'build', 'Release', 'wasapi.node'),
    path.join(addonDir, 'build', 'Release', 'ui-automation.node'),
  ];
  
  let copied = false;
  for (const srcPath of possiblePaths) {
    if (fs.existsSync(srcPath)) {
      const targetPath = path.join(ROOT_DIR, 'resources', 'native', path.basename(srcPath));
      fs.copyFileSync(srcPath, targetPath);
      console.log(`   📋 Copied ${path.basename(srcPath)} to resources/native/`);
      copied = true;
      break;
    }
  }
  
  if (!copied) {
    // Search for any .node file in build directory
    const buildReleaseDir = path.join(addonDir, 'build', 'Release');
    if (fs.existsSync(buildReleaseDir)) {
      const files = fs.readdirSync(buildReleaseDir).filter(f => f.endsWith('.node'));
      if (files.length > 0) {
        for (const file of files) {
          fs.copyFileSync(path.join(buildReleaseDir, file), path.join(ROOT_DIR, 'resources', 'native', file));
          console.log(`   📋 Copied ${file} to resources/native/`);
        }
        copied = true;
      }
    }
  }
  
  return copied;
}

function buildAll() {
  console.log('🚀 Building native addons for InterviewClaudePilte...\n');
  
  const vsPath = checkVisualStudio();
  if (!vsPath) {
    console.error('\n❌ Visual Studio with C++ workload is required!');
    console.log('   Please install Visual Studio 2019/2022 with "Desktop development with C++" workload');
    console.log('   Download: https://visualstudio.microsoft.com/downloads/');
    process.exit(1);
  }
  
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

// Run if executed directly
if (require.main === module) {
  buildAll();
}

module.exports = { buildAll, buildAddon, checkVisualStudio };

// fs already required at top