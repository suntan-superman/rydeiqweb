const admin = require('firebase-admin');
const functions = require('firebase-functions');
const { operate } = require('./standardRide');

// Isolate the synthetic workflow from all historical scheduled and payment triggers.
if (process.env.GCLOUD_PROJECT === 'demo-anyryde-ar02') {
  admin.initializeApp();
} else {
  Object.assign(exports, require('./index'));
}
exports.standardRide = functions.runWith({secrets:['APIFY_ANYRYDE_TOKEN'],minInstances:1,memory:'512MB'}).https.onCall(async (input, context) => {
  try {
    return await operate(input, context);
  } catch (e) {
    console.warn('standardRide failed', { operation: input?.operation, code: e.code, message: e.message });
    throw e;
  }
});
const automaticBidding = require('./automaticBidding');
exports.automaticBidding = functions.https.onCall(automaticBidding.handle);
exports.evaluateAutomaticBid = functions.runWith({secrets:['APIFY_ANYRYDE_TOKEN','GOOGLE_MAPS_BACKEND_API_KEY'],memory:'512MB'})
  .firestore.document('integrationTests/standard/driverDiscovery/{uid}/offers/{rideId}')
  .onCreate(automaticBidding.invitation);

exports.webWorkspace = require('./webWorkspace');
exports.foundingDriverInterest = require('./foundingDrivers').submit;
exports.rideVoice = functions.runWith({secrets:['TWILIO_ACCOUNT_SID','TWILIO_AUTH_TOKEN','TWILIO_FROM_NUMBER']})
  .https.onCall(async (input, context) => {
    if (!context.auth) throw new functions.https.HttpsError('unauthenticated', 'Sign in first.');
    return require('./rideCommunications').call(input, context.auth);
  });
exports.rideVoiceInbound = functions.runWith({secrets:['TWILIO_ACCOUNT_SID','TWILIO_AUTH_TOKEN']})
  .https.onRequest(require('./voiceWebhooks').inbound);
exports.rideVoiceStatus = functions.runWith({secrets:['TWILIO_ACCOUNT_SID','TWILIO_AUTH_TOKEN']})
  .https.onRequest(require('./voiceWebhooks').status);
exports.stripeTest = functions.runWith({secrets:['STRIPE_TEST_SECRET_KEY']})
  .https.onCall(require('./stripeTest').handle);
exports.stripeTestWebhook = functions.runWith({secrets:['STRIPE_TEST_WEBHOOK_SECRET','STRIPE_TEST_SECRET_KEY']})
  .https.onRequest(require('./stripeTest').webhook);
exports.stripeTestRideChanged = functions.runWith({secrets:['STRIPE_TEST_SECRET_KEY']})
  .firestore.document('integrationTests/standard/rideRequests/{rideId}')
  .onUpdate(require('./stripeTest').rideChanged);
exports.processReservations = functions.runWith({secrets:['STRIPE_TEST_SECRET_KEY']})
  .pubsub.schedule('every 5 minutes').timeZone('America/Los_Angeles')
  .onRun(require('./reservationMonitor').process);
exports.adminCommunications = functions.runWith({secrets:['TWILIO_ACCOUNT_SID','TWILIO_AUTH_TOKEN','TWILIO_FROM_NUMBER']})
  .https.onCall(require('./adminCommunications').handle);

const notificationDelivery = require('./notificationDelivery');
exports.notifyDriverInvitation = functions.firestore.document('integrationTests/standard/driverDiscovery/{uid}/offers/{rideId}').onCreate(notificationDelivery.invitation);
exports.notifyRideTransition = functions.firestore.document('integrationTests/standard/rideRequests/{rideId}').onUpdate(notificationDelivery.rideChanged);
exports.notifyDriverReview = functions.firestore.document('driverApplications/{uid}').onUpdate(notificationDelivery.reviewChanged);

exports.anyRydeMaps = functions.runWith({secrets:['GOOGLE_MAPS_BACKEND_API_KEY'],maxInstances:10,minInstances:1,memory:'512MB'}).https.onCall(require('./maps').lookup);

exports.refreshDriverFuel = functions.pubsub.schedule('0 5 * * *').timeZone('America/Los_Angeles').onRun(()=>require('./vehicleEconomics').refreshFuel());
