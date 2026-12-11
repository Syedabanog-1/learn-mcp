/**
 * The two pages the OAuth flow sends a person to. Both run in the browser and
 * send the signed authorization request (`oauth_query`, the page's own query
 * string) back to Better Auth, which then continues the flow and tells the
 * page where to go next.
 */
const STYLE = `
  body{font-family:system-ui,sans-serif;background:#f5f5f4;color:#1c1917;display:flex;justify-content:center;padding:48px 16px;margin:0}
  main{background:#fff;max-width:380px;width:100%;padding:28px;border-radius:12px;box-shadow:0 1px 4px rgba(0,0,0,.08)}
  h1{font-size:20px;margin:0 0 4px} p{color:#57534e;font-size:14px;margin:0 0 16px}
  label{display:block;font-size:13px;margin:12px 0 4px} input{width:100%;box-sizing:border-box;padding:9px;border:1px solid #d6d3d1;border-radius:8px;font-size:14px}
  button{width:100%;padding:10px;margin-top:16px;border:0;border-radius:8px;background:#1c1917;color:#fff;font-size:14px;cursor:pointer}
  button.secondary{background:#e7e5e4;color:#1c1917}
  .switch{font-size:13px;margin-top:14px;text-align:center} .switch a{color:#1c1917}
  .error{color:#b91c1c;font-size:13px;min-height:18px;margin-top:10px}
  ul{font-size:14px;padding-left:18px}`;

const SCRIPT_HELPERS = `
  const oauthQuery = window.location.search.slice(1);
  const show = (msg) => { document.getElementById("error").textContent = msg; };
  async function post(path, body) {
    const res = await fetch("/api/auth" + path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ ...body, oauth_query: oauthQuery }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || data.error_description || "Something went wrong (" + res.status + ")");
    if (data.url) { window.location.href = data.url; return; }
    show("Signed in, but the app didn't say where to go next. Go back to Claude or ChatGPT and connect again.");
  }`;

export function signInPage(): Response {
  return html(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sign in to Stockroom</title><style>${STYLE}</style></head><body><main>
<h1 id="title">Sign in to Stockroom</h1>
<p>Connect your Stockroom sales data to your AI app.</p>
<form id="form">
  <div id="nameRow" hidden><label for="name">Your name</label><input id="name" autocomplete="name"></div>
  <label for="email">Email</label><input id="email" type="email" required autocomplete="email">
  <label for="password">Password</label><input id="password" type="password" required minlength="8" autocomplete="current-password">
  <button type="submit" id="submit">Sign in</button>
</form>
<div class="error" id="error"></div>
<div class="switch"><a href="#" id="toggle">New here? Create an account</a></div>
</main><script>${SCRIPT_HELPERS}
  let signUp = false;
  document.getElementById("toggle").onclick = (e) => {
    e.preventDefault(); signUp = !signUp;
    document.getElementById("nameRow").hidden = !signUp;
    document.getElementById("title").textContent = signUp ? "Create your Stockroom account" : "Sign in to Stockroom";
    document.getElementById("submit").textContent = signUp ? "Create account" : "Sign in";
    document.getElementById("toggle").textContent = signUp ? "Already have an account? Sign in" : "New here? Create an account";
  };
  document.getElementById("form").onsubmit = async (e) => {
    e.preventDefault(); show("");
    const email = document.getElementById("email").value, password = document.getElementById("password").value;
    try {
      if (signUp) await post("/sign-up/email", { name: document.getElementById("name").value || email, email, password });
      else await post("/sign-in/email", { email, password });
    } catch (err) { show(err.message); }
  };
</script></body></html>`);
}

export function consentPage(url: URL): Response {
  const client = url.searchParams.get("client_id") ?? "an app";
  const scopes = (url.searchParams.get("scope") ?? "").split(" ").filter(Boolean);
  const scopeItems = scopes.map((s) => `<li>${escapeHtml(s)}</li>`).join("");
  return html(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Allow access to Stockroom</title><style>${STYLE}</style></head><body><main>
<h1>Allow access?</h1>
<p><strong>${escapeHtml(client)}</strong> wants to read your Stockroom sales data for your company.</p>
${scopeItems ? `<p>It asks for:</p><ul>${scopeItems}</ul>` : ""}
<button id="allow">Allow</button><button class="secondary" id="deny">Deny</button>
<div class="error" id="error"></div>
</main><script>${SCRIPT_HELPERS}
  document.getElementById("allow").onclick = () => post("/oauth2/consent", { accept: true }).catch((e) => show(e.message));
  document.getElementById("deny").onclick = () => post("/oauth2/consent", { accept: false }).catch((e) => show(e.message));
</script></body></html>`);
}

function html(body: string): Response {
  return new Response(body, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'",
      "x-frame-options": "DENY",
    },
  });
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
