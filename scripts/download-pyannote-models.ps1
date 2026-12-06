<#
.SYNOPSIS
    Download pyannote models from Hugging Face (requires authentication)
.DESCRIPTION
    This script helps download pyannote models from Hugging Face.
    You need to accept the license agreements on Hugging Face first.
.NOTES
    Run in PowerShell as Administrator for best results.
#>

param(
    [string]$ModelsDir = "$PSScriptRoot\..\resources\models",
    [string]$HfToken = ""  # Optional: Hugging Face token for authenticated downloads
)

Write-Host "Downloading pyannote models from Hugging Face..." -ForegroundColor Green

# Ensure directory exists
if (-not (Test-Path $ModelsDir)) {
    New-Item -ItemType Directory -Path $ModelsDir -Force | Out-Null
    Write-Host "Created directory: $ModelsDir"
}

# Models to download
$models = @(
    @{
        name = "pyannote-segmentation.onnx"
        url = "https://huggingface.co/pyannote/segmentation-3.0/resolve/main/model.onnx"
        hfPage = "https://huggingface.co/pyannote/segmentation-3.0"
    }
    @{
        name = "pyannote-embedding.onnx"
        url = "https://huggingface.co/pyannote/embedding/resolve/main/model.onnx"
        hfPage = "https://huggingface.co/pyannote/embedding"
    }
)

foreach ($model in $models) {
    $destPath = Join-Path $ModelsDir $model.name
    
    if (Test-Path $destPath) {
        $size = (Get-Item $destPath).Length / 1MB
        if ($size -gt 0.1) {
            Write-Host ("Skipping {0} (already exists, {1:F1} MB)" -f $model.name, $size) -ForegroundColor Yellow
            continue
        } else {
            Write-Host "Re-downloading $($model.name) (existing file is empty)..." -ForegroundColor Yellow
            Remove-Item $destPath -Force
        }
    }
    
    Write-Host "`nDownloading $($model.name)..." -ForegroundColor Cyan
    Write-Host "   From: $($model.url)" -ForegroundColor Gray
    Write-Host "   To: $destPath" -ForegroundColor Gray
    Write-Host "   NOTE: This model requires accepting the license on Hugging Face first!" -ForegroundColor Yellow
    Write-Host "   Visit: $($model.hfPage) and click 'Agree and access repository'" -ForegroundColor Yellow
    
    try {
        if ($HfToken) {
            $headers = @{ Authorization = "Bearer $HfToken" }
            Invoke-WebRequest -Uri $model.url -OutFile $destPath -Headers $headers -ErrorAction Stop
        } else {
            # Try without token (works if license already accepted)
            Invoke-WebRequest -Uri $model.url -OutFile $destPath -ErrorAction Stop
        }
        
        $size = (Get-Item $destPath).Length / 1MB
        if ($size -gt 0.1) {
            Write-Host ("Downloaded $($model.name) ({0:F1} MB)" -f $size) -ForegroundColor Green
        } else {
            Write-Host "File downloaded but appears empty. You may need to:" -ForegroundColor Yellow
            Write-Host "   1. Visit $($model.hfPage) and accept the license" -ForegroundColor Yellow
            Write-Host "   2. Generate a Hugging Face token at https://huggingface.co/settings/tokens" -ForegroundColor Yellow
            Write-Host "   3. Re-run with -HfToken parameter" -ForegroundColor Yellow
            Remove-Item $destPath -Force
        }
    } catch {
        Write-Host "Failed to download $($model.name): $($_.Exception.Message)" -ForegroundColor Red
        Write-Host "   Manual download required:" -ForegroundColor Yellow
        Write-Host "   1. Visit $($model.hfPage) and accept license" -ForegroundColor Yellow
        Write-Host "   2. Download model.onnx manually" -ForegroundColor Yellow
        Write-Host "   3. Rename to $($model.name) and place in $ModelsDir" -ForegroundColor Yellow
    }
}

Write-Host "`nPyannote model download process complete!" -ForegroundColor Green
Write-Host "`nNext steps:" -ForegroundColor Cyan
Write-Host "   1. Verify models are in: $ModelsDir" -ForegroundColor Cyan
Write-Host "   2. Run: npm run build:native" -ForegroundColor Cyan
Write-Host "   3. Run: npm run build" -ForegroundColor Cyan
Write-Host "   4. Run: npm start" -ForegroundColor Cyan