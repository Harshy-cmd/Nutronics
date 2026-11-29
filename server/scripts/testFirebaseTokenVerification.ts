import assert from "node:assert/strict";
import crypto from "node:crypto";
import { verifyFirebaseIdToken, setFirebaseSigningKeysForTesting } from "../src/services/firebaseToken.js";

// Helper: build a signed JWT using Node crypto RSA
function createSignedJwt(header: object, claims: object, privateKeyPem: string): string {
  const encHeader = Buffer.from(JSON.stringify(header)).toString("base64url");
  const encClaims = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const toSign = `${encHeader}.${encClaims}`;
  const sign = crypto.createSign("RSA-SHA256");
  sign.update(toSign);
  const signature = sign.sign(privateKeyPem, "base64url");
  return `${toSign}.${signature}`;
}

async function runTest() {
  console.log("=== RUNNING OFFLINE FIREBASE/GOOGLE TOKEN VERIFICATION SUITE ===");

  const testProjectId = "nutronics-offline-test";
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const testKid = "offline-test-kid-1";
  const jwkPublic = publicKey.export({ format: "jwk" }) as any;
  jwkPublic.kid = testKid;
  jwkPublic.alg = "RS256";
  jwkPublic.use = "sig";
  jwkPublic.kty = "RSA";

  // Pre-populate signing key cache (100% offline, zero network requests)
  setFirebaseSigningKeysForTesting([jwkPublic], 3600);

  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  const nowSec = Math.floor(Date.now() / 1000);

  const validHeader = { alg: "RS256", kid: testKid };
  const baseValidClaims = {
    iss: `https://securetoken.google.com/${testProjectId}`,
    aud: testProjectId,
    sub: "firebase-user-sub-12345",
    email: "clinical.staff@example.com",
    email_verified: true,
    auth_time: nowSec - 10,
    iat: nowSec - 10,
    exp: nowSec + 3600,
  };

  // 1. Valid locally signed token succeeds
  const validToken = createSignedJwt(validHeader, baseValidClaims, privateKeyPem);
  const verified = await verifyFirebaseIdToken(validToken, testProjectId);
  assert.equal(verified.sub, baseValidClaims.sub, "Decoded user ID matches");
  assert.equal(verified.email, baseValidClaims.email, "Decoded email matches");
  console.log("✓ Valid locally signed token verifies cleanly");

  // 2. Wrong issuer -> throws 'Invalid Firebase token issuer'
  const wrongIssToken = createSignedJwt(validHeader, { ...baseValidClaims, iss: "https://untrusted-issuer.example.com" }, privateKeyPem);
  await assert.rejects(
    () => verifyFirebaseIdToken(wrongIssToken, testProjectId),
    /Invalid Firebase token issuer/,
    "Expected rejection for wrong issuer"
  );
  console.log("✓ Wrong issuer rejected with 'Invalid Firebase token issuer'");

  // 3. Wrong audience -> throws 'Firebase token belongs to a different project'
  const wrongAudToken = createSignedJwt(validHeader, { ...baseValidClaims, aud: "different-project-id" }, privateKeyPem);
  await assert.rejects(
    () => verifyFirebaseIdToken(wrongAudToken, testProjectId),
    /Firebase token belongs to a different project/,
    "Expected rejection for wrong audience"
  );
  console.log("✓ Wrong audience rejected with 'Firebase token belongs to a different project'");

  // 4. Expired token -> throws 'Firebase token has expired or is not yet valid'
  const expiredToken = createSignedJwt(validHeader, { ...baseValidClaims, exp: nowSec - 60 }, privateKeyPem);
  await assert.rejects(
    () => verifyFirebaseIdToken(expiredToken, testProjectId),
    /Firebase token has expired or is not yet valid/,
    "Expected rejection for expired token"
  );
  console.log("✓ Expired token rejected with 'Firebase token has expired or is not yet valid'");

  // 5. email_verified false -> throws 'Firebase account email is not verified'
  const unverifiedEmailToken = createSignedJwt(validHeader, { ...baseValidClaims, email_verified: false }, privateKeyPem);
  await assert.rejects(
    () => verifyFirebaseIdToken(unverifiedEmailToken, testProjectId),
    /Firebase account email is not verified/,
    "Expected rejection for unverified email"
  );
  console.log("✓ email_verified=false rejected with 'Firebase account email is not verified'");

  // 6. Unsigned / malformed token -> throws
  await assert.rejects(
    () => verifyFirebaseIdToken("malformed.token.string", testProjectId),
    /Malformed Firebase token|Unsupported Firebase token signature/,
    "Expected rejection for malformed token"
  );
  console.log("✓ Malformed token rejected");

  // 7. Unsigned token with alg: 'none' -> throws 'Unsupported Firebase token signature'
  const algNoneHeader = { alg: "none" };
  const encNoneHeader = Buffer.from(JSON.stringify(algNoneHeader)).toString("base64url");
  const encNoneClaims = Buffer.from(JSON.stringify(baseValidClaims)).toString("base64url");
  const algNoneToken = `${encNoneHeader}.${encNoneClaims}.`;
  await assert.rejects(
    () => verifyFirebaseIdToken(algNoneToken, testProjectId),
    /Unsupported Firebase token signature/,
    "Expected rejection for unsigned token with alg none"
  );
  console.log("✓ Unsigned token (alg none) rejected with 'Unsupported Firebase token signature'");

  // 8. Token signed with non-RS256 algorithm (e.g. HS256) -> throws 'Unsupported Firebase token signature'
  const hs256Header = { alg: "HS256", kid: testKid };
  const encHs256Header = Buffer.from(JSON.stringify(hs256Header)).toString("base64url");
  const encHs256Claims = Buffer.from(JSON.stringify(baseValidClaims)).toString("base64url");
  const hs256Signature = crypto.createHmac("sha256", "secret-key").update(`${encHs256Header}.${encHs256Claims}`).digest("base64url");
  const hs256Token = `${encHs256Header}.${encHs256Claims}.${hs256Signature}`;
  await assert.rejects(
    () => verifyFirebaseIdToken(hs256Token, testProjectId),
    /Unsupported Firebase token signature/,
    "Expected rejection for token signed with non-RS256 algorithm"
  );
  console.log("✓ Non-RS256 algorithm (HS256) rejected with 'Unsupported Firebase token signature'");

  // 9. Invalid signature (tampered payload) -> throws 'Invalid Firebase token signature'
  const tamperedToken = `${validToken.split(".")[0]}.${Buffer.from(JSON.stringify({ ...baseValidClaims, sub: "attacker-id" })).toString("base64url")}.${validToken.split(".")[2]}`;
  await assert.rejects(
    () => verifyFirebaseIdToken(tamperedToken, testProjectId),
    /Invalid Firebase token signature/,
    "Expected rejection for tampered signature"
  );
  console.log("✓ Tampered signature rejected with 'Invalid Firebase token signature'");

  // 10. Production guard on test-only setter
  const prevEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    assert.throws(
      () => setFirebaseSigningKeysForTesting([jwkPublic]),
      /setFirebaseSigningKeysForTesting cannot be called in production/,
      "Expected error when calling test setter in production"
    );
    console.log("✓ setFirebaseSigningKeysForTesting is strictly blocked under NODE_ENV=production");
  } finally {
    process.env.NODE_ENV = prevEnv;
  }

  // 11. Key cache expiry
  // Re-seed with a past TTL (already expired)
  setFirebaseSigningKeysForTesting([jwkPublic], -1);
  // An expired cache causes getSigningKeys to re-fetch from Google (where testKid is absent or network fails offline)
  await assert.rejects(
    () => verifyFirebaseIdToken(validToken, testProjectId),
    /Firebase token signing key was not found|Could not retrieve Firebase signing keys|fetch failed/,
    "Expected cache miss and network re-fetch attempt when cached keys are expired"
  );
  console.log("✓ Cached signing keys strictly expire and trigger re-fetch");

  console.log("\n=======================================================");
  console.log("✓ ALL OFFLINE FIREBASE/GOOGLE TOKEN TESTS PASSED (100%)");
  console.log("=======================================================");
}

runTest().catch((err) => {
  console.error("FATAL ERROR in testFirebaseTokenVerification:", err);
  process.exit(1);
});
