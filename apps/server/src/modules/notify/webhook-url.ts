import { NOTIFY_PROVIDERS, type NotifyProvider } from '@srh/shared';

function maskSecret(secret: string): string {
  if (secret.length <= 4) return '****';
  return `${secret.slice(0, 4)}****`;
}

/** 保留可辨认的服务商、路径和凭据前缀，遮盖所有凭据位置。 */
export function maskUrl(raw: string, provider?: NotifyProvider): string {
  try {
    const url = new URL(raw);
    url.username = '';
    url.password = '';
    url.hash = '';
    for (const [name, value] of [...url.searchParams]) {
      if (value) url.searchParams.set(name, maskSecret(value));
    }
    if (provider) {
      const { pathPrefix } = NOTIFY_PROVIDERS[provider];
      const suffix = url.pathname.slice(pathPrefix.length);
      if (url.pathname.startsWith(pathPrefix)) {
        url.pathname =
          provider === 'feishu' && suffix ? pathPrefix + maskSecret(suffix) : pathPrefix;
      } else {
        url.pathname = pathPrefix;
      }
    } else {
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length) {
        parts[parts.length - 1] = maskSecret(parts[parts.length - 1]!);
        url.pathname = `/${parts.join('/')}`;
      }
    }
    return url.toString();
  } catch {
    return '（地址不合法）';
  }
}
