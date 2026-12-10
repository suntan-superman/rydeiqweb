[CmdletBinding()]
param([string] $ReportFile = '')
$ErrorActionPreference = 'Stop'
$readToken = & gcloud auth print-access-token 2>$null
if ($LASTEXITCODE -ne 0 -or -not $readToken) { throw 'Existing gcloud read authorization is unavailable.' }
$stripeSecret = & gcloud secrets versions access latest --secret=STRIPE_TEST_SECRET_KEY --project=ryde-9d4bf 2>$null
if ($LASTEXITCODE -ne 0 -or -not $stripeSecret.StartsWith('sk_test_')) { throw 'Existing Stripe sandbox secret is unavailable; live keys are forbidden.' }
$providerHeaders = @{Authorization='Basic '+[Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("${stripeSecret}:"))}
$firestoreHeaders = @{Authorization="Bearer $readToken"}
$base='https://firestore.googleapis.com/v1/projects/ryde-9d4bf/databases/(default)/documents/integrationTests/standard'
$records=Invoke-RestMethod -Uri "$base/stripeTestTransactions?pageSize=100" -Headers $firestoreHeaders -TimeoutSec 20
$checks=@()
foreach($record in @($records.documents | Where-Object {$_.fields.status.stringValue -in @('captured','refunded')} | Select-Object -First 20)) {
  $fields=$record.fields
  $intent=Invoke-RestMethod -Uri ('https://api.stripe.com/v1/payment_intents/'+$fields.intentId.stringValue) -Headers $providerHeaders -TimeoutSec 20
  if ($intent.livemode) { throw 'Live transaction encountered; verification stopped.' }
  $charge=Invoke-RestMethod -Uri ('https://api.stripe.com/v1/charges/'+$intent.latest_charge+'?expand[]=balance_transaction') -Headers $providerHeaders -TimeoutSec 20
  $rideId=($record.name -split '/')[-1]
  $ride=Invoke-RestMethod -Uri "$base/rideRequests/$rideId" -Headers $firestoreHeaders -TimeoutSec 20
  $earning=Invoke-RestMethod -Uri "$base/earnings/$rideId" -Headers $firestoreHeaders -TimeoutSec 20
  $payment=Invoke-RestMethod -Uri "$base/payments/$rideId" -Headers $firestoreHeaders -TimeoutSec 20
  $issues=@()
  if ($intent.status -ne 'succeeded') { $issues += 'PaymentIntent is not captured' }
  if ($ride.fields.acceptedBid.mapValue.fields.quote.mapValue.fields.totalCents.integerValue -ne $fields.amountCents.integerValue) { $issues += 'accepted fare mismatch' }
  if ($earning.fields.amountCents.integerValue -ne $fields.payoutCents.integerValue -or $earning.fields.driverId.stringValue -ne $ride.fields.driverId.stringValue) { $issues += 'driver earnings mismatch' }
  if ($payment.fields.status.stringValue -ne 'stripe_test_captured') { $issues += 'payment record not captured' }
  if ($intent.amount_received -ne [int]$fields.amountCents.integerValue) { $issues += 'captured amount mismatch' }
  if ($intent.application_fee_amount -ne [int]$fields.platformFeeCents.integerValue) { $issues += 'platform fee mismatch' }
  if ($charge.balance_transaction.fee -ne [int]$fields.processingCostCents.integerValue) { $issues += 'processing expense mismatch' }
  if ($charge.amount_refunded -ne [int]$fields.refundCents.integerValue) { $issues += 'refund amount mismatch' }
  $transfer=$null
  if ($charge.transfer) { $transfer=Invoke-RestMethod -Uri ('https://api.stripe.com/v1/transfers/'+$charge.transfer) -Headers $providerHeaders -TimeoutSec 20 }
  $checks += [pscustomobject]@{rideId=($record.name -split '/')[-1];intentId=$intent.id;chargeId=$charge.id;transferId=$charge.transfer;capturedCents=$intent.amount_received;platformFeeCents=$intent.application_fee_amount;recordedDriverCompensationCents=[int]$fields.payoutCents.integerValue;processingCents=$charge.balance_transaction.fee;refundedCents=$charge.amount_refunded;transferAmountCents=$transfer.amount;transferReversedCents=$transfer.amount_reversed;status=if($issues.Count){'FAIL'}else{'PASS'};issues=$issues}
}
$eventRecords=Invoke-RestMethod -Uri "$base/stripeTestWebhookEvents?pageSize=100" -Headers $firestoreHeaders -TimeoutSec 20
$evidence=[pscustomobject]@{verifiedAt=[DateTime]::UtcNow.ToString('o');mode='stripe_test';newTransactions=0;mutations=0;checks=$checks;recordedSignedWebhookEvents=@($eventRecords.documents).Count;note='Existing provider evidence only. Transfer amounts are not bank payouts. Refund/reversal branches without existing records are covered by deterministic mocks only.'}
if ($ReportFile) { $parent=Split-Path -Parent $ReportFile; New-Item -ItemType Directory -Path $parent -Force | Out-Null; $evidence|ConvertTo-Json -Depth 10|Set-Content -LiteralPath $ReportFile }
$evidence|ConvertTo-Json -Depth 10
Remove-Variable stripeSecret,readToken,providerHeaders,firestoreHeaders -ErrorAction SilentlyContinue
if (@($checks | Where-Object status -eq 'FAIL').Count) { exit 1 }
