/* Аутентификация UI: тіркелу / логин / шығу. JWT localStorage-та (api.js), әр сұранысқа Bearer қосылады.
 *  POST /auth/register (JSON) -> POST /auth/login (form-data) -> GET /auth/me
 */
let authMode = "login";

function renderAuthBox() {
  const b = $("#authBox"), u = state.user;
  b.innerHTML = u
    ? `<span class="whoami">${safe(u.username)}${u.role === "admin" ? ' <span class="rolebadge">admin</span>' : ""}</span><button class="smallbtn" id="logoutBtn">${t("logout")}</button>`
    : `<button class="smallbtn" id="loginBtn">${t("login")}</button><button class="smallbtn primarybtn" id="signupBtn">${t("signup")}</button>`;
  $("#logoutBtn")?.addEventListener("click", logout);
  $("#loginBtn")?.addEventListener("click", () => openAuth("login"));
  $("#signupBtn")?.addEventListener("click", () => openAuth("signup"));
}
window.renderAuthBox = renderAuthBox;

/* Токен бар болса, кім екенін серверден сұрайды (токен жарамсыз болса api.js оны өшіреді). */
async function loadUser() {
  state.user = null;
  if (getToken()) {
    const r = await api("/auth/me");
    if (r.ok) state.user = r.data;
  }
  renderAuthBox();
}

function logout() {
  setToken(null); state.user = null; state.volunteer = null;
  renderAuthBox(); refresh(); toast(t("loggedOut"));
}

// api.js 401 алғанда шақырады: токен мерзімі бітті немесе жарамсыз
window.onUnauthorized = () => {
  if (!state.user) return;
  state.user = null; state.volunteer = null;
  renderAuthBox(); renderAll(); toast(t("sessionEnded"), "err");
};

function openAuth(mode) {
  authMode = mode; const signup = mode === "signup", f = $("#authForm");
  $("#authTitle").textContent = t(signup ? "signupTitle" : "loginTitle");
  $("#authEmailRow").style.display = signup ? "" : "none";
  f.email.required = signup;
  $("#authUserLbl").textContent = t(signup ? "usernameLbl" : "userOrEmail");
  $("#authHint").textContent = signup ? t("pwHint") : "";
  f.password.autocomplete = signup ? "new-password" : "current-password";
  $("#authSubmit").textContent = t(signup ? "signup" : "login");
  $("#authSwitch").textContent = t(signup ? "haveAccount" : "noAccount");
  $("#authMsg").textContent = ""; $("#authMsg").className = "formmsg";
  const d = $("#authDialog"); if (!d.open) d.showModal();
  f.username.focus();
}
window.openAuth = openAuth;
$("#authSwitch").addEventListener("click", () => openAuth(authMode === "login" ? "signup" : "login"));
$("#authClose").addEventListener("click", () => $("#authDialog").close());
document.addEventListener("click", e => { const b = e.target.closest("[data-open-auth]"); if (b) openAuth(b.dataset.openAuth); });

/* Клиент жағындағы алдын ала тексеру (сервер бәрібір қайта тексереді). */
function validateAuth(f, signup) {
  const user = f.username.value.trim(), pw = f.password.value;
  if (signup && !/^\S+@\S+\.\S+$/.test(f.email.value.trim())) return t("vEmail");
  if (user.length < 3) return t("vUserShort");
  if (signup && !/^[\p{L}\p{N}_.-]+$/u.test(user)) return t("vUserChars");
  if (pw.length < 8) return t("vPwShort");
  if (signup && !(/\p{L}/u.test(pw) && /\d/.test(pw))) return t("vPwMix");
  return null;
}

/* Сервер жауабын түсінікті мәтінге айналдыру: бэкенд іске қосылмаған болса - не істеу керегін айтамыз */
function authError(r) {
  if (location.protocol === "file:") return t("errFileProtocol");
  if (r.status === 0 || r.status === 404 || r.status === 405) return t("errNoBackend", { url: API_BASE || location.origin });
  if (r.status === 409) return r.error.includes("email") ? t("errEmailTaken") : t("errUserTaken");
  return r.error;
}

$("#authForm").addEventListener("submit", async e => {
  e.preventDefault();
  const f = e.target, msg = $("#authMsg"), signup = authMode === "signup";
  msg.textContent = ""; msg.className = "formmsg err";
  const invalid = validateAuth(f, signup);
  if (invalid) { msg.textContent = invalid; return; }
  await busy($("#authSubmit"), async () => {
    if (signup) {
      const r = await api("/auth/register", { body: { email: f.email.value.trim(), username: f.username.value.trim(), password: f.password.value }, auth: false });
      if (!r.ok) { msg.textContent = authError(r); return; }
    }
    const r = await api("/auth/login", { form: { username: f.username.value.trim(), password: f.password.value }, auth: false });
    if (!r.ok) { msg.textContent = r.status === 401 ? t("errBadLogin") : authError(r); return; }
    setToken(r.data.access_token);
    await loadUser();
    f.reset(); $("#authDialog").close(); toast(`${t("welcome")} ${state.user ? state.user.username : ""}`);
    await refresh();
  });
});

/* Бастапқы жүктеу: алдымен user (токен болса), сосын барлық деректер */
(async () => { await loadUser(); await refresh(); })();
