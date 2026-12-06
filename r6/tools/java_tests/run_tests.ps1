$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$JbrBin = if ($env:AGY_TEST_JDK_BIN) { $env:AGY_TEST_JDK_BIN } elseif ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME "bin" } else { "C:\Program Files\Android\Android Studio\jbr\bin" }
$Javac = Join-Path $JbrBin "javac.exe"
$Java = Join-Path $JbrBin "java.exe"

$LocalAppData = $env:LOCALAPPDATA
$UniqueRunId = "java_tests_run_${PID}_$([guid]::NewGuid().ToString('N').Substring(0,8))"
$TestTempBase = if ($env:AGY_TEST_TMP_ROOT) { $env:AGY_TEST_TMP_ROOT } else { Join-Path $env:USERPROFILE ".gemini\antigravity\scratch\teamwork_tmp" }
$TmpRoot = Join-Path $TestTempBase $UniqueRunId
$OutClasses = Join-Path $TmpRoot "classes"
$WorkDir = Join-Path $TmpRoot "work"
New-Item -ItemType Directory -Force -Path $OutClasses, $WorkDir | Out-Null

$ShimsDir = Join-Path $PSScriptRoot "shims"
$TestSrcDir = Join-Path $PSScriptRoot "src"
$MainSrcDir = Join-Path $RepoRoot "app\src\main\java"

$RealJavaFiles = @(
    "com\agy\prompts\CoreOffsetProfile.java",
    "com\agy\prompts\CoreProfileRegistry.java",
    "com\agy\prompts\DerivedCoreValidator.java",
    "com\agy\prompts\DerivedCoreManager.java",
    "com\agy\prompts\PromptManager.java",
    "com\agy\runtime\ManifestVerifier.java",
    "com\agy\runtime\CoreInstaller.java",
    "com\agy\runtime\EmulatorCoreCompat.java",
    "com\agy\runtime\EmulatorRunnerInstaller.java",
    "com\agy\gateway\GatewayAuth.java",
    "com\agy\gateway\GatewayRequestReader.java",
    "com\agy\install\NativeEnvPlatform.java",
    "com\agy\install\EnvPaths.java",
    "com\agy\install\PrefixSandboxEnv.java",
    "com\agy\install\TextFileDetector.java",
    "com\agy\install\TermuxShebangRewriter.java",
    "com\agy\shell\RootStatusPolicy.java",
    "com\agy\shell\ToolProbePolicy.java",
    "com\agy\runtime\EnvInstallScheduler.java",
    "com\agy\runtime\RuntimePaths.java",
    "com\agy\runtime\RuntimeConfig.java",
    "com\agy\runtime\RuntimeManager.java",
    "com\agy\core\StartupStage.java",
    "com\agy\core\StartupDiagnostic.java",
    "com\agy\core\CoreRuntimeState.java",
    "com\agy\core\CoreReadyProbe.java",
    "com\agy\core\CoreLogWriter.java",
    "com\agy\core\CoreRestartPolicy.java",
    "com\agy\core\WakeLockHolder.java",
    "com\agy\core\CoreProcessSupervisor.java",
    "com\agy\util\Sha256.java",
    "com\agy\util\AtomicFileWriter.java",
    "com\agy\util\AssetUnpacker.java",
    "com\agy\util\IoUtil.java",
    "com\agy\util\FileModeUtil.java",
    "com\agy\util\PathSafety.java",
    "com\agy\util\FileSharePolicy.java",
    "com\agy\util\SensitiveDataRedactor.java",
    "com\agy\util\CoreUrl.java",
    "com\agy\util\ErrorText.java",
    "com\agy\util\ProcessUtils.java",
    "com\agy\util\StreamDrain.java",
    "com\agy\log\LogRingBuffer.java",
    "com\agy\log\CrashRecorder.java",
    "com\agy\ui\splash\LogExporter.java",
    "com\agy\oauth\OAuthConstants.java",
    "com\agy\oauth\OAuthTokenStore.java",
    "com\agy\oauth\CoreAuthFilePolicy.java",
    "com\agy\accounts\VaultCryptoProvider.java",
    "com\agy\accounts\AndroidKeystoreVaultCrypto.java",
    "com\agy\accounts\GoogleOAuthClient.java",    "com\agy\accounts\QuotaStatusParser.java",    "com\agy\accounts\QuotaRefreshDiagnostics.java",
    "com\agy\accounts\AccountOAuthServer.java",
    "com\agy\accounts\AccountVault.java",
    "com\agy\accounts\VaultFileTransaction.java",
    "com\agy\accounts\AccountManager.java",
    "com\agy\accounts\QuotaFailover.java",
    "com\agy\theme\ThemeColors.java",
    "com\agy\theme\ThemePrefs.java",
    "com\agy\ui\webview\DesktopModePrefs.java",
    "com\agy\usage\UsageEventContract.java",
    "com\agy\usage\UsageStorageBackend.java",
    "com\agy\usage\UsageFilePublication.java",
    "com\agy\usage\UsageMigrationVerifier.java",
    "com\agy\usage\UsageIndexManager.java",
    "com\agy\backup\StorageSpaceProvider.java",
    "com\agy\backup\AndroidStorageSpaceProvider.java",
    "com\agy\backup\BackupManager.java",
    "com\agy\workspace\WorkspaceIndexManager.java",
    "com\agy\workbench\WorkspaceGitBridge.java",
    "com\agy\net\SystemProxyResolver.java",
    "com\agy\net\HealingLogStore.java",
    "com\agy\net\NetQuotaHealingManager.java"
)

try {
    $AllSources = @()
    Get-ChildItem -Path $ShimsDir -Recurse -Filter "*.java" | Where-Object { $_.FullName -ne (Join-Path $ShimsDir "com\agy\util\AssetUnpacker.java") } | ForEach-Object { $AllSources += ($_.FullName -replace '\\','/') }
    foreach ($rel in $RealJavaFiles) {
        $AllSources += ((Join-Path $MainSrcDir $rel) -replace '\\','/')
    }
    Get-ChildItem -Path $TestSrcDir -Recurse -Filter "*.java" | ForEach-Object { $AllSources += ($_.FullName -replace '\\','/') }

    $ArgFile = Join-Path $TmpRoot "test_sources.txt"
    $Quoted = $AllSources | ForEach-Object { '"' + $_ + '"' }
    [System.IO.File]::WriteAllLines($ArgFile, $Quoted, (New-Object System.Text.UTF8Encoding $false))

    Write-Host "[*] Compiling pure-JVM test suites ($($AllSources.Count) files, no android.jar)..."
    & $Javac -encoding UTF-8 -source 1.8 -target 1.8 -d $OutClasses "@$ArgFile"
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }

    & $Java -cp $OutClasses com.agy.util.FileSharePolicyTest
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    & $Java -cp $OutClasses com.agy.gateway.GatewayFramingTest
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[*] Running PublicationCompatibilityTestSuite..."
    & $Java -cp $OutClasses PublicationCompatibilityTestSuite $WorkDir $OutClasses
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[*] Running NextPublicationSafetyTestSuite..."
    & $Java -cp $OutClasses NextPublicationSafetyTestSuite $WorkDir
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[*] Running QuotaFailoverTestSuite..."
    & $Java -cp $OutClasses com.agy.accounts.QuotaFailoverTestSuite $WorkDir
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Write-Host "[*] Running QuotaStatusParserTestSuite..."    & $Java -cp $OutClasses com.agy.accounts.QuotaStatusParserTestSuite    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }    Write-Host "[*] Running AccountBackgroundRefreshTestSuite..."    & $Java -cp $OutClasses com.agy.accounts.AccountBackgroundRefreshTestSuite $WorkDir    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[*] Running LoadCodeAssistTierTestSuite..."
    & $Java -cp $OutClasses com.agy.accounts.LoadCodeAssistTierTestSuite $WorkDir
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }    Write-Host "[*] Running QuotaRefreshDiagnosticsTestSuite (synthetic redaction only)..."    & $Java -cp $OutClasses com.agy.accounts.QuotaRefreshDiagnosticsTestSuite    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Write-Host "[*] Running VaultTransactionTestSuite..."
    & $Java -cp $OutClasses com.agy.accounts.VaultTransactionTestSuite $WorkDir
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[*] Running VaultIntegrationTestSuite..."
    & $Java -cp $OutClasses com.agy.accounts.VaultIntegrationTestSuite $WorkDir
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[*] Running CoreAuthFilePolicyTestSuite (synthetic metadata and host shell only)..."
    & $Java -cp $OutClasses com.agy.oauth.CoreAuthFilePolicyTestSuite $WorkDir "C:\Program Files\Git\bin\bash.exe"
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[*] Running StreamPublicationTestSuite..."
    & $Java -cp $OutClasses com.agy.util.StreamPublicationTestSuite $WorkDir
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[*] Running AssetPublicationRegression..."
    & $Java -cp $OutClasses AssetPublicationRegression $WorkDir
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[*] Running AtomicFileWriterTestSuite..."
    & $Java -cp $OutClasses com.agy.util.AtomicFileWriterTestSuite $WorkDir
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[*] Running M1RuntimeTestSuite..."
    & $Java -cp $OutClasses M1RuntimeTestSuite $WorkDir
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }

    Write-Host "[*] Running GatewayAuthTestSuite..."
    & $Java -cp $OutClasses com.agy.gateway.GatewayAuthTestSuite $WorkDir
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[*] Running EmulatorRunnerInstallerTestSuite..."
    & $Java -cp $OutClasses com.agy.runtime.EmulatorRunnerInstallerTestSuite $WorkDir
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[*] Running DiagnosticExportTestSuite..."
    & $Java -cp $OutClasses DiagnosticExportTestSuite $WorkDir
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[*] Running M2PromptsTestSuite..."
    & $Java -cp $OutClasses M2PromptsTestSuite $WorkDir
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }

    Write-Host "[*] Running M3UsageIndexTestSuite..."
    & $Java -cp $OutClasses M3UsageIndexTestSuite $WorkDir
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }

    Write-Host "[*] Running UsageFilePublicationTestSuite..."
    & $Java -cp $OutClasses UsageFilePublicationTestSuite $WorkDir
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[*] Running M3VaultBackupTestSuite..."
    & $Java -cp $OutClasses M3VaultBackupTestSuite $WorkDir
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }

    Write-Host "[*] Running M4WorkspaceTestSuite..."
    & $Java -cp $OutClasses M4WorkspaceTestSuite $WorkDir
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }

    Write-Host "[*] Running M4WorkbenchGitTestSuite..."
    & $Java -cp $OutClasses M4WorkbenchGitTestSuite $WorkDir
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }

    Write-Host "[*] Running NetQuotaHealingTestSuite..."
    & $Java -cp $OutClasses NetQuotaHealingTestSuite $WorkDir
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }

    $AndroidJar = Join-Path $RepoRoot "tools\android.jar"
    if (Test-Path $AndroidJar) {
        $AppClasses = Join-Path $TmpRoot "app_classes"
        New-Item -ItemType Directory -Force -Path $AppClasses | Out-Null
        $AppSources = @()
        Get-ChildItem -Path $MainSrcDir -Recurse -Filter "*.java" | ForEach-Object { $AppSources += ($_.FullName -replace '\\','/') }
        $AppSources += ((Join-Path $ShimsDir "com\agy\R.java") -replace '\\','/')
        $AppSources += ((Join-Path $ShimsDir "com\agy\BuildConfig.java") -replace '\\','/')
        $AppArgFile = Join-Path $TmpRoot "app_sources.txt"
        $AppQuoted = $AppSources | ForEach-Object { '"' + $_ + '"' }
        [System.IO.File]::WriteAllLines($AppArgFile, $AppQuoted, (New-Object System.Text.UTF8Encoding $false))
        Write-Host "[*] Compiling all app/src/main/java classes ($($AppSources.Count) files, -cp tools/android.jar)..."
        & $Javac -encoding UTF-8 -source 1.8 -target 1.8 -cp $AndroidJar -d $AppClasses "@$AppArgFile"
        if ($LASTEXITCODE -ne 0) {
            exit $LASTEXITCODE
        }
    }
} finally {
    if (Test-Path -LiteralPath $TmpRoot) {
        $ResolvedTestRoot = [IO.Path]::GetFullPath($TmpRoot)
        $AllowedTestBase = [IO.Path]::GetFullPath($TestTempBase).TrimEnd([char]92)
        if ([IO.Path]::GetDirectoryName($ResolvedTestRoot) -ne $AllowedTestBase -or
            [IO.Path]::GetFileName($ResolvedTestRoot) -ne $UniqueRunId) {
            throw "Refusing cleanup outside the owned test fixture"
        }
        $FixtureInfo = Get-Item -LiteralPath $ResolvedTestRoot -Force
        if (($FixtureInfo.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
            throw "Refusing cleanup of a replaced fixture link"
        }
        Remove-Item -LiteralPath $ResolvedTestRoot -Recurse -Force -ErrorAction Stop
    }
}
exit 0
