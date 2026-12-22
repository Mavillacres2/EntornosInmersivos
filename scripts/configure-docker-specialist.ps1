param([switch]$SelfTest, [switch]$Gui)
$ErrorActionPreference = 'Stop'
$projectDirectory = Split-Path -Parent $PSScriptRoot
$docker = Join-Path $env:ProgramFiles 'Docker\Docker\resources\bin\docker.exe'
if (-not (Test-Path -LiteralPath $docker)) { $docker = (Get-Command docker -ErrorAction Stop).Source }
$helper = Join-Path $PSScriptRoot 'docker-specialist-credentials.mjs'
$statusFile = Join-Path $projectDirectory 'reports\specialist-setup-status.json'
$originalOutputEncoding = $OutputEncoding
$OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$secureFirst = $null
$secureSecond = $null
$password = $null
$confirmation = $null

function Get-PlainValue([Security.SecureString]$Value) {
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}

function Invoke-CredentialHelper([string]$Mode, [string]$PasswordValue) {
    $mount = $helper + ':/opt/specialist-setup.mjs:ro'
    $inputJson = @{ password = $PasswordValue } | ConvertTo-Json -Compress
    try {
        $result = $inputJson | & $docker compose --progress quiet run --rm --no-deps -T --volume $mount backend node /opt/specialist-setup.mjs $Mode
        if ($LASTEXITCODE -ne 0) { throw 'Falló la comprobación de credenciales en Docker.' }
        return ($result | Out-String | ConvertFrom-Json)
    } finally { $inputJson = $null }
}


function Read-PasswordForm {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    $form = New-Object Windows.Forms.Form
    $form.Text = 'Configurar especialista - Entornos Inmersivos'
    $form.ClientSize = New-Object Drawing.Size(490,310)
    $form.StartPosition = 'CenterScreen'
    $form.FormBorderStyle = 'FixedDialog'
    $form.MaximizeBox = $false
    $form.MinimizeBox = $false
    $form.TopMost = $true
    $intro = New-Object Windows.Forms.Label
    $intro.Text = 'Elige tu contraseña (12 a 256 caracteres). No la envíes por chat.'
    $intro.SetBounds(20,15,450,38)
    $firstLabel = New-Object Windows.Forms.Label
    $firstLabel.Text = 'Nueva contraseña'
    $firstLabel.SetBounds(20,58,430,20)
    $first = New-Object Windows.Forms.TextBox
    $first.UseSystemPasswordChar = $true
    $first.MaxLength = 256
    $first.SetBounds(20,82,445,27)
    $count = New-Object Windows.Forms.Label
    $count.Text = '0 caracteres (mínimo 12)'
    $count.SetBounds(20,113,440,20)
    $secondLabel = New-Object Windows.Forms.Label
    $secondLabel.Text = 'Repite la contraseña'
    $secondLabel.SetBounds(20,142,430,20)
    $second = New-Object Windows.Forms.TextBox
    $second.UseSystemPasswordChar = $true
    $second.MaxLength = 256
    $second.SetBounds(20,166,445,27)
    $errorLabel = New-Object Windows.Forms.Label
    $errorLabel.ForeColor = [Drawing.Color]::DarkRed
    $errorLabel.SetBounds(20,202,445,38)
    $save = New-Object Windows.Forms.Button
    $save.Text = 'Guardar y configurar'
    $save.SetBounds(270,258,195,32)
    $cancel = New-Object Windows.Forms.Button
    $cancel.Text = 'Cancelar'
    $cancel.SetBounds(145,258,110,32)
    $cancel.DialogResult = [Windows.Forms.DialogResult]::Cancel
    $form.CancelButton = $cancel
    $form.AcceptButton = $save
    $first.Add_TextChanged({$count.Text = [string]$first.Text.Length + ' caracteres (mínimo 12)'})
    $save.Add_Click({
        if($first.Text.Length -lt 12) {$errorLabel.Text='Escribe al menos 12 caracteres.';return}
        if($first.Text -cne $second.Text) {$errorLabel.Text='Las contraseñas no coinciden. Revisa ambos campos.';return}
        $form.Tag = @{
            First = (ConvertTo-SecureString $first.Text -AsPlainText -Force)
            Second = (ConvertTo-SecureString $second.Text -AsPlainText -Force)
        }
        $first.Clear()
        $second.Clear()
        $form.DialogResult = [Windows.Forms.DialogResult]::OK
        $form.Close()
    })
    $form.Controls.AddRange(@($intro,$firstLabel,$first,$count,$secondLabel,$second,$errorLabel,$save,$cancel))
    $form.Add_Shown({$first.Focus()})
    try {
        if($form.ShowDialog() -ne [Windows.Forms.DialogResult]::OK) {throw 'Configuración cancelada.'}
        return $form.Tag
    } finally {$first.Clear();$second.Clear();$form.Dispose()}
}

Push-Location $projectDirectory
try {
    if ($SelfTest) {
        $result = Invoke-CredentialHelper 'hash' 'Sintetica-Ñ-2026-test-only!'
        if ($result.passwordHash -notmatch '^scrypt\$[0-9a-f]{48}\$[0-9a-f]{128}$') { throw 'Formato de hash inválido.' }
        Write-Host 'SelfTest aprobado: entrada UTF-8 y hash existente del backend. No se modificó .env.'
        exit 0
    }
    New-Item -ItemType Directory -Force -Path (Join-Path $projectDirectory 'reports') | Out-Null
    @{ status = 'waiting-for-password'; updatedAt = [DateTime]::UtcNow.ToString('o') } | ConvertTo-Json | Set-Content -LiteralPath $statusFile -Encoding UTF8
    Write-Host 'CONFIGURAR ACCESO DEL ESPECIALISTA EN DOCKER'
    Write-Host 'Elige una contraseña de 12 a 256 caracteres. No se mostrará al escribir.'
    if ($Gui) {
        $chosen = Read-PasswordForm
        $secureFirst = $chosen.First
        $secureSecond = $chosen.Second
        $chosen = $null
    } else {
        $secureFirst = Read-Host 'Nueva contraseña' -AsSecureString
        $secureSecond = Read-Host 'Repite la contraseña' -AsSecureString
    }
    $password = Get-PlainValue $secureFirst
    $confirmation = Get-PlainValue $secureSecond
    if ($password.Length -lt 12 -or $password.Length -gt 256) { throw 'La contraseña debe tener entre 12 y 256 caracteres.' }
    if ($password -cne $confirmation) { throw 'Las contraseñas no coinciden. Ejecuta nuevamente el comando.' }
    $confirmation = $null
    $result = Invoke-CredentialHelper 'hash' $password
    if ($result.passwordHash -notmatch '^scrypt\$[0-9a-f]{48}\$[0-9a-f]{128}$') { throw 'El backend devolvió un formato de hash inválido.' }
    $envFile = Join-Path $projectDirectory '.env'
    $content = if (Test-Path -LiteralPath $envFile) { [IO.File]::ReadAllText($envFile) } else { '' }
    # Single quotes preserve dollar signs literally when Compose reads .env.
    $line = "SPECIALIST_PASSWORD_HASH='" + $result.passwordHash + "'"
    if ($content -match '(?m)^SPECIALIST_PASSWORD_HASH=') {
        $content = [regex]::Replace($content, '(?m)^SPECIALIST_PASSWORD_HASH=[^\r\n]*', [Text.RegularExpressions.MatchEvaluator]{ param($match) $line })
    } else { $content = $content.TrimEnd() + [Environment]::NewLine + $line + [Environment]::NewLine }
    [IO.File]::WriteAllText($envFile, $content, (New-Object Text.UTF8Encoding($false)))
    $result = $null
    Write-Host 'Reiniciando frontend y backend para aplicar el acceso. MongoDB se conserva.'
    & $docker compose up -d --no-deps --force-recreate --wait --wait-timeout 120 backend frontend
    if ($LASTEXITCODE -ne 0) { throw 'La contraseña se guardó, pero Docker no pudo reiniciar los servicios.' }
    $verified = Invoke-CredentialHelper 'verify' $password
    if (-not $verified.verified) { throw 'La verificación del acceso no fue aprobada.' }
    @{ status = 'configured-and-verified'; updatedAt = [DateTime]::UtcNow.ToString('o'); url = 'http://localhost:8080' } | ConvertTo-Json | Set-Content -LiteralPath $statusFile -Encoding UTF8
    Write-Host 'LISTO: contraseña configurada y acceso verificado.' -ForegroundColor Green
    Write-Host 'Ingresa en http://localhost:8080 con la contraseña que acabas de elegir.'
} catch {
    @{ status = 'failed'; updatedAt = [DateTime]::UtcNow.ToString('o'); error = $_.Exception.Message } | ConvertTo-Json | Set-Content -LiteralPath $statusFile -Encoding UTF8
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
} finally {
    $password = $null
    $confirmation = $null
    if ($secureFirst) { $secureFirst.Dispose() }
    if ($secureSecond) { $secureSecond.Dispose() }
    $OutputEncoding = $originalOutputEncoding
    Pop-Location
}
