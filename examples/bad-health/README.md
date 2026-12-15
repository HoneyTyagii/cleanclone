# Notes service

Use Node.js 24. From this directory, run

```sh
npm ci
npm run dev
```

Check `GET http://127.0.0.1:3210/health`. Expect HTTP 200 and the JSON object `{"ok":true}`.
