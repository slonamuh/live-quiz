# The relay

A small program that passes messages between the teacher's laptop and the students' phones when a network blocks direct connections. It runs on Cloudflare Workers. **The quiz does not use it yet**: for now only the [connection check](https://slonamuh.github.io/live-quiz/check/) does, to find out whether it helps your devices.

- It stores nothing and keeps no logs of the messages.
- It answers only pages of our site (`SITES` in `wrangler.jsonc`), and only the laptop that holds a session's key can open that session.
- One session takes up to 300 devices. The size and the number of messages from a phone are limited.

## Put it online (one time, about 10 minutes)

You need a free Cloudflare account. No payment card is needed for the free plan.

1. Make an account at https://dash.cloudflare.com/sign-up and turn on two-step login (My Profile → Authentication).
2. In the dashboard open **Workers & Pages**. If it asks for a **workers.dev** name, choose a neutral one, for example `live-quiz-app`. **This name is public: do not use your own name or email.**
3. In a terminal, in this repository:

   ```bash
   npm install
   cd relay
   npx wrangler login      # opens the browser: sign in and allow it
   npx wrangler deploy
   ```

4. The last lines show the address, like `https://live-quiz-relay.live-quiz-app.workers.dev`. Open it: it must say **Live Quiz relay: running**.
5. Put this address into `address.txt`, with `wss://` instead of `https://` and no `/` at the end. Then run `npm run build`, `npm test`, commit and publish.

Never put a password or a Cloudflare token into this repository. The address is not a secret.

## Later

- After a change to `worker.js`: `cd relay && npx wrangler deploy`.
- To switch it off: empty `address.txt` and rebuild, or delete the Worker in the Cloudflare dashboard.
- The free plan has a daily limit. If it is reached, the relay stops until the next day (midnight UTC); direct connections go on working. The dashboard shows how much is used.
