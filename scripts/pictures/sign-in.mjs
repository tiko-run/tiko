import { request } from "@playwright/test";

const PASSWORD = process.env.PASSWORD;

/** Signs in as the admin once for all tests, and puts the tour away. */
export default async function signIn(config) {
  if (!PASSWORD) throw new Error("Set PASSWORD to the admin's password");
  const { baseURL, storageState } = config.projects[0].use;
  const api = await request.newContext({ baseURL });
  const call = async (method, path, data) => {
    const answer = await api.fetch(path, { method, data });
    if (!answer.ok())
      throw new Error(
        `${method} ${path}: ${answer.status()} ${await answer.text()}`,
      );
    return answer;
  };
  await call("POST", "/api/auth/login", {
    username: "admin",
    password: PASSWORD,
  });
  const { me } = await (await call("GET", "/api/auth/status")).json();
  if (me.must_change_password) {
    if (process.env.FIRST_PASSWORD !== "1")
      throw new Error("Sign in once and set a password first");
    // Away and back, as scripts/smoke.py does: only for a stack that is thrown away.
    for (const [current, next] of [
      [PASSWORD, `${PASSWORD}-pictures`],
      [`${PASSWORD}-pictures`, PASSWORD],
    ])
      await call("PUT", "/api/me/password", { current, new: next });
  }
  await call("PATCH", "/api/me/onboarding", { tour_seen: true, hidden: true });
  await api.storageState({ path: storageState });
  await api.dispose();
}
