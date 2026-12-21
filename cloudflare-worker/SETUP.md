# Free Gemini Proxy Setup (Cloudflare Worker + GitHub Pages)

This keeps **Study** hosted for free on GitHub Pages while keeping your Gemini API key private on Cloudflare's free tier (**100,000 requests/day**, no credit card required).

## 1. Get a free Gemini API key
1. Open [Google AI Studio](https://aistudio.google.com/apikey).
2. Click **Create API key** and copy it. (Free tier works for `gemini-helium`.)

## 2. Create a free Cloudflare Worker (takes ~2 minutes in your browser)
1. Sign up for a free account at [dash.cloudflare.com](https://dash.cloudflare.com/).
2. Go to **Workers & Pages** → **Create** → **Create Worker**.
3. Name it `study-gemini-proxy` and click **Deploy**.
4. Click **Edit code**, delete the sample code, paste the entire contents of `cloudflare-worker/worker.js`, and click **Deploy**.

## 3. Add your secret key & optional email lock
Inside your Worker in Cloudflare, open **Settings → Variables and Secrets**:
1. Add a **Secret**:
   - Name: `GEMINI_API_KEY`
   - Value: *(paste your Gemini API key from step 1)*
2. *(Recommended)* Add a plain **Variable** so only your Google account can use your key:
   - Name: `ALLOWED_EMAIL`
   - Value: `EllaGOlson29@gmail.com`

Click **Save and Deploy**.

## 4. Connect it to GitHub Pages
1. Copy your Worker URL from Cloudflare (looks like `https://study-gemini-proxy.yourname.workers.dev`).
2. On GitHub, open `https://github.com/ellagolson/Study-App-/settings/variables/actions`.
3. Click **New repository variable**:
   - Name: `VITE_GEMINI_PROXY_URL`
   - Value: *(your Worker URL)*
4. Go to **Actions** → **Deploy Study to GitHub Pages** → **Run workflow** (or push any commit).

Once that finishes, open **Study**, sign in with Google, upload slides or a PDF, and choose **Gemini AI**! If you're offline, the built-in **On-device** parser continues to work as before.
