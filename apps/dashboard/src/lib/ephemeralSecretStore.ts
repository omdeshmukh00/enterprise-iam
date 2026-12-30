interface CreatedSecretEntry {
  iamSecretKey: string;
  iamIdentityUrl: string;
}

const oneTimeSecretMemoryMap = new Map<string, CreatedSecretEntry>();
const oneTimeClientSecretMap = new Map<string, string>();

export function setOneTimeCreatedSecret(applicationId: string, entry: CreatedSecretEntry): void {
  oneTimeSecretMemoryMap.set(applicationId, entry);
}

export function getOneTimeCreatedSecret(applicationId: string): CreatedSecretEntry | null {
  return oneTimeSecretMemoryMap.get(applicationId) ?? null;
}

export function clearOneTimeCreatedSecret(applicationId: string): void {
  oneTimeSecretMemoryMap.delete(applicationId);
}

export function setOneTimeClientSecret(clientId: string, rawSecret: string): void {
  oneTimeClientSecretMap.set(clientId, rawSecret);
}

export function getOneTimeClientSecret(clientId: string): string | null {
  return oneTimeClientSecretMap.get(clientId) ?? null;
}

export function clearOneTimeClientSecret(clientId: string): void {
  oneTimeClientSecretMap.delete(clientId);
}
