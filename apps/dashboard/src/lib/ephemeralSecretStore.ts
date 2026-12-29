interface CreatedSecretEntry {
  iamSecretKey: string;
  iamIdentityUrl: string;
}

const oneTimeSecretMemoryMap = new Map<string, CreatedSecretEntry>();

export function setOneTimeCreatedSecret(applicationId: string, entry: CreatedSecretEntry): void {
  oneTimeSecretMemoryMap.set(applicationId, entry);
}

export function getOneTimeCreatedSecret(applicationId: string): CreatedSecretEntry | null {
  return oneTimeSecretMemoryMap.get(applicationId) ?? null;
}

export function clearOneTimeCreatedSecret(applicationId: string): void {
  oneTimeSecretMemoryMap.delete(applicationId);
}
