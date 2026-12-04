# Last Pair

Run on Ubuntu with Node.js 24 or newer. Open a terminal in this directory and run:

    npm start

Open http://127.0.0.1:3000 for the shop or http://127.0.0.1:3000/owner for store management. Press Ctrl+C to stop. If port 3000 is busy, run PORT=3001 npm start and use the address printed in the terminal.

The local demo opens with 12 sample products and empty order history. Store data persists in last-pair.sqlite between runs. This loopback-only server gives your local browser owner access. Use sample addresses for demo cash-on-delivery orders. No Cloudflare or payment credentials are needed.

Edit the storefront in public/ and restart to rebuild it. Run npm test for the in-memory checkout checks.
