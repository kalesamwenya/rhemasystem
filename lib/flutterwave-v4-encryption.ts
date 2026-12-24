type FlutterwaveEncryptedCard = {
  nonce: string;
  encrypted_card_number: string;
  encrypted_expiry_month: string;
  encrypted_expiry_year: string;
  encrypted_cvv: string;
};

const nonceAlphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function createNonce(): string {
  const nonce: string[] = [];
  const random = new Uint8Array(16);
  while (nonce.length < 12) {
    crypto.getRandomValues(random);
    for (const value of random) {
      if (value < 248) nonce.push(nonceAlphabet[value % nonceAlphabet.length]);
      if (nonce.length === 12) break;
    }
  }
  return nonce.join('');
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function encodeBase64(value: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(value)));
}

export async function encryptFlutterwaveCard(
  card: { number: string; expiryMonth: string; expiryYear: string; cvv: string },
  base64Key: string,
): Promise<FlutterwaveEncryptedCard> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Secure card encryption is unavailable in this browser.');
  }
  const keyBytes = decodeBase64(base64Key);
  if (keyBytes.byteLength !== 32) {
    throw new Error('The Flutterwave encryption key is invalid.');
  }
  const nonce = createNonce();
  const iv = new TextEncoder().encode(nonce);
  const keyMaterial = new ArrayBuffer(keyBytes.byteLength);
  new Uint8Array(keyMaterial).set(keyBytes);
  const key = await crypto.subtle.importKey('raw', keyMaterial, { name: 'AES-GCM' }, false, ['encrypt']);
  const encryptField = async (value: string) => encodeBase64(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(value),
  ));

  const [encryptedCardNumber, encryptedExpiryMonth, encryptedExpiryYear, encryptedCvv] = await Promise.all([
    encryptField(card.number.replace(/\D/g, '')),
    encryptField(card.expiryMonth),
    encryptField(card.expiryYear),
    encryptField(card.cvv),
  ]);
  return {
    nonce,
    encrypted_card_number: encryptedCardNumber,
    encrypted_expiry_month: encryptedExpiryMonth,
    encrypted_expiry_year: encryptedExpiryYear,
    encrypted_cvv: encryptedCvv,
  };
}
