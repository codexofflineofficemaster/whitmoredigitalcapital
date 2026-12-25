# Run the Whitmore sandbox

Use the review branch in a separate worktree with Node 22.13+ or Node 24 and the locked dependencies. Run as a normal user on Linux. The launcher accepts a shell with NODE_ENV=production. It starts a separate development process on loopback with its own database and keys. The website process keeps its production settings. Do not point either process at the other database.

    node scripts/start-sandbox.js YOUR_ADMIN_EMAIL

Replace YOUR_ADMIN_EMAIL with the email you choose for the first sandbox administrator. The terminal prints the private setup link. Set a password and enroll two-step login. Use the normal Team page to invite a second finance reviewer and a designated reviewer with Identity review permission. Each uses a separate login.

The listener is restricted to 127.0.0.1 on port 4317. If running on a server, forward local port 4317 to 127.0.0.1:4317 using the SSH connection. Open http://127.0.0.1:4317/register on the forwarded connection. Keep the terminal private. Local confirmation links appear there instead of being emailed. Data and encryption keys persist under ~/.whitmore-sandbox. Restart with the same OS user and port. Stop with Ctrl+C.

No customers, reviewers, orders or balances are preloaded. Create your own sandbox account via registration. Confirm email, enable two-step login, then use sample images only for the identity workflow. Review the submission under Identity review. Phone handoff requires a separately configured private HTTPS staging site accessible from the phone. Loopback is local to each device.

Under Sandbox finance, create and enable a wallet option. From Wallet, choose Deposit, enter units of the chosen asset, and submit. Review the test reference, amount, network, QR and expiry. The QR carries no payment instructions. In Sandbox finance, simulate receipt and confirmation. One reviewer approves and another settles. Refresh the customer's checkout, overview and statement. Test partial payment, wrong network, expiry and reversal separately.

This local simulation uses the existing test ledger. It cannot verify external provider settlement or webhooks. The separate official provider test form requires a working provider sandbox. Leave credentials blank. The launcher starts the web application without the production background workers. See [the rehearsal checklist](sandbox-rehearsal-checklist.md) for the scope of the other modules.
