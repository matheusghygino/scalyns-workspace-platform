param(
  [string]$DatabaseUrl = $env:DATABASE_URL
)

if (-not $DatabaseUrl) {
  $envContent = Get-Content -Path ".env" -ErrorAction SilentlyContinue
  foreach ($line in $envContent) {
    if ($line -match '^DATABASE_URL=(.*)') {
      $DatabaseUrl = $matches[1]
      break
    }
  }
}

if (-not $DatabaseUrl) {
  Write-Error "DATABASE_URL not found. Create a .env file or set the environment variable."
  exit 1
}

Write-Host "Resetting database..." -ForegroundColor Yellow

# Parse the URL to extract components
$uri = [System.Uri]$DatabaseUrl
$dbName = $uri.AbsolutePath.TrimStart('/')
$server = $uri.Host
$port = $uri.Port
$user = $uri.UserInfo.Split(':')[0]
$pass = $uri.UserInfo.Split(':')[1]

# Drop and recreate the database
$env:PGPASSWORD = $pass
& "psql" -h $server -p $port -U $user -d "postgres" -c "DROP DATABASE IF EXISTS `"$dbName`";"
if ($LASTEXITCODE -ne 0) {
  Write-Error "Failed to drop database. Make sure PostgreSQL is running."
  exit 1
}

& "psql" -h $server -p $port -U $user -d "postgres" -c "CREATE DATABASE `"$dbName`";"
if ($LASTEXITCODE -ne 0) {
  Write-Error "Failed to create database."
  exit 1
}

Write-Host "Database reset complete. Running migrations..." -ForegroundColor Green

pnpm db:migrate
if ($LASTEXITCODE -ne 0) {
  Write-Error "Migration failed."
  exit 1
}

pnpm db:seed
if ($LASTEXITCODE -ne 0) {
  Write-Error "Seeding failed."
  exit 1
}

Write-Host "Database reset, migrated and seeded successfully." -ForegroundColor Green
