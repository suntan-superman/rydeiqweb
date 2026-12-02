# AnyRyde M-06 payment flow

## Current development flow

Stripe **test mode only** is enabled as a separate payment choice. The existing simulated wallet, rides, receipts, and historical records remain available. A rider selects an offer, adds or selects a Stripe test card in the native PaymentSheet, and confirms a manual-capture PaymentIntent for the accepted upfront total. The backend verifies the authorization and the exact ride, rider, driver, bid revision, amount, and versioned fee snapshot before awarding the ride. A successful completion requests capture; cancellation requests release. Stripe webhooks and an idempotent ride transition reconcile the test transaction. No test payout is represented as a bank deposit.

The Stripe test customer, connected Express account, authorization, charge, application fee, transfer, processing cost, refund, payout, and driver balance are separate records. The Financials screen reports these separately from simulated records and flags missing operating expenses. Manual operating expenses have their own register. Communications provider costs are linked by provider event ID so they are not counted twice.

The driver starts hosted Stripe Express test onboarding from Earnings. Test connected-account eligibility is a prerequisite for a Stripe test ride; simulated rides do not require it. The rider can continue using simulation while a driver completes onboarding. Stripe account setup remains in test mode and does not imply commercial eligibility.

## Proposed commercial money flow — not activated

For standard rides, evaluate a destination charge on the Workside platform account: the passenger's full mandatory upfront total is charged once, Stripe routes the driver allocation to the connected account, and the versioned AnyRyde platform fee is retained through an application fee. Record taxes, airport fees, tolls, insurance recovery, and other pass-through charges in distinct components before enabling them. Capture after completed service; release an authorization for a canceled ride. Approved changes to destination or stops require a new customer-approved amount before capture if the original authorization is insufficient. Refunds should reverse the related transfer and application fee according to the final published policy.

Before commercial activation, the owner must settle Connect account type, driver payout timing, fee and tax policy, refunds and disputes, card network costs, insurance, licensing, and commercial terms. No live Stripe key or commercial payment route is used by M-06. Driver eligibility for simulated rides remains separate from commercial transport eligibility.

## Communications boundary

In-app ride messaging uses ride-scoped Firestore records with participant-only access while a ride is active. Private calling uses the existing Twilio number as a bridge and does not show either participant's phone number to the other. Administrator push and in-app messages are the default. SMS is optional and requires an estimated cost preview. The existing Twilio number's inbound SMS and voice webhooks point to a shared Workside service, so inbound SMS relay and inbound call handling require separate routing work before they can be claimed as operational. No call recording is enabled.
