// GET /.well-known/openai-apps-challenge — ChatGPT's app-directory domain check.
//
// During submission the OpenAI portal issues a token and fetches it from this
// path on the MCP server's host to confirm who controls it. The body must be
// the token and nothing else. The token is public by design: it proves control
// of the domain and authorises nothing.
//
// 404 while NUXT_OPENAI_APPS_CHALLENGE is empty, so the path says nothing
// until a submission is under way. See docs/chatgpt/README.md.

export default defineEventHandler((event) => {
  const token = String(useRuntimeConfig().openaiAppsChallenge ?? '').trim()
  setResponseHeader(event, 'Content-Type', 'text/plain; charset=utf-8')
  if (!token) {
    setResponseStatus(event, 404)
    return 'Not found\n'
  }
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return token
})
