// These two programs run by absolute path. Do not forward the account,
// session directory, developer tokens or language/runtime configuration.
function selected(env,keys) {
  const result={};
  for (const key of keys) {
    const value=env[key];
    if (typeof value==='string' && value) result[key]=value;
  }
  return result;
}

export function resolverEnv(env) {
  return selected(env,['SystemRoot','WINDIR','TEMP','TMP']);
}

export function configuredProxy(env) {
  return env.https_proxy || env.HTTPS_PROXY || env.all_proxy || env.ALL_PROXY ||
    env.http_proxy || env.HTTP_PROXY;
}

export function curlEnv(env,proxy) {
  const child=selected(env,['SystemRoot','WINDIR','CURL_CA_BUNDLE','SSL_CERT_FILE','SSL_CERT_DIR']);
  // curl handles bypass lists itself. Keep the existing lower-case precedence
  // and pass only the winning proxy, not every potential credential.
  if (env.no_proxy) child.no_proxy=env.no_proxy;
  else if (env.NO_PROXY) child.NO_PROXY=env.NO_PROXY;
  if (proxy) child.HTTPS_PROXY=proxy;
  return child;
}
