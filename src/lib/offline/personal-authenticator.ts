import { decodeBytes } from "./authorization-types";

export async function personalPrf(credentialId: string, salt: string) {
  if (!window.isSecureContext || !window.PublicKeyCredential) {
    throw new Error("OFFLINE_AUTHENTICATOR_UNSUPPORTED");
  }
  const extensions: AuthenticationExtensionsClientInputs & {
    prf: { eval: { first: Uint8Array<ArrayBuffer> } };
  } = { prf: { eval: { first: decodeBytes(salt) } } };
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rpId: window.location.hostname,
      allowCredentials: [{ id: decodeBytes(credentialId), type: "public-key" }],
      userVerification: "required",
      timeout: 60_000,
      extensions,
    },
  }) as PublicKeyCredential | null;
  const result = assertion?.getClientExtensionResults() as
    (AuthenticationExtensionsClientOutputs & { prf?: { results?: { first: ArrayBuffer } } }) | undefined;
  const prf = result?.prf?.results?.first;
  if (!prf || prf.byteLength !== 32) throw new Error("OFFLINE_AUTHENTICATOR_UNSUPPORTED");
  return new Uint8Array(prf);
}
