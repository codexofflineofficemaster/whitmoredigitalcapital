# Put the site on your server

You need an **empty** server that you own or rent, with Ubuntu 24.04 or newer, or Debian 12 or newer, 1 GB of memory or more, and a way to log in to it. It takes about 20 minutes.

Never send passwords, private keys or the setup link to anyone, in chat or by email.

## 1. Point the domain at the server

Where you bought whitmoredigitalcapital.com, open its DNS settings and add two records. Use your server's address in place of `YOUR.SERVER.ADDRESS`. Remove any older A or AAAA records for the same two names.

| Type | Name | Value |
| --- | --- | --- |
| A | @ | YOUR.SERVER.ADDRESS |
| A | www | YOUR.SERVER.ADDRESS |

In your hosting company's control panel, allow incoming ports **80** and **443**. It may call this a firewall or security group.

## 2. Log in to the server

Use the "Console" or "Log in" button in your hosting company's control panel. Everything below is typed or pasted there, one block at a time.

Check the server first:

```
grep PRETTY_NAME /etc/os-release
sudo ls /var/www /opt
```

The first line should say Ubuntu 24.04 or newer, or Debian 12 or newer. If the second command lists folders you recognise from another website, stop and ask for help.

## 3. Let the server read the code

This makes a key that can only read this one repository.

```
sudo apt-get update && sudo apt-get install -y git openssh-client
sudo install -d -m 700 /root/.ssh
sudo test -f /root/.ssh/whitmore || sudo ssh-keygen -t ed25519 -N "" -C whitmore-server -f /root/.ssh/whitmore
sudo cat /root/.ssh/whitmore.pub
```

Copy the line that starts with `ssh-ed25519`. Open [Add deploy key](https://github.com/codexofflineofficemaster/whitmoredigitalcapital/settings/keys/new) on GitHub (or in the repository: **Settings, Deploy keys, Add deploy key**). Type `Whitmore server` as the title, paste the line into "Key", leave "Allow write access" **unticked**, and save. This line is public, so it is fine to copy. The other file, `/root/.ssh/whitmore` without `.pub`, is private and never leaves the server.

Test it:

```
sudo ssh -i /root/.ssh/whitmore -o IdentitiesOnly=yes -T git@github.com
```

The first time, it asks if you trust github.com. The ED25519 fingerprint should be `SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU`, which is on [GitHub's published list](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints). If it matches, type `yes`. You should then see "Hi codexofflineofficemaster/whitmoredigitalcapital! You've successfully authenticated". It adds that GitHub does not provide shell access, which is normal. "Permission denied" means the key was not saved on GitHub.

## 4. Download the code

```
sudo mkdir -p /opt/whitmore
sudo git clone -c core.sshCommand="ssh -i /root/.ssh/whitmore -o IdentitiesOnly=yes" git@github.com:codexofflineofficemaster/whitmoredigitalcapital.git /opt/whitmore/app
```

It ends with "Resolving deltas: 100%, done" or goes back to the prompt without an error.

## 5. Install

```
sudo bash /opt/whitmore/app/deploy/install.sh whitmoredigitalcapital.com
```

It installs everything, creates the secrets on the server, turns on HTTPS, the firewall and nightly backups, and says when the site is live. If it stops, it says why, and you can run it again.

## 6. Make yourself the first admin

Use your own email and name:

```
sudo bash /opt/whitmore/app/deploy/create-admin.sh you@example.com "Your Name"
```

Open the link it prints, choose a password and scan the code with an authenticator app. Then go to **Settings** and **AI** to add your email server and AI keys.

## Later

**Update the site:** `sudo bash /opt/whitmore/app/deploy/update.sh`. It backs up first and goes back if the new version does not start.

**Back up now:** `sudo systemctl start whitmore-backup`

**See errors:** `sudo journalctl -u whitmore -n 50`

**Keep a copy somewhere else.** Nightly backups are in `/var/backups/whitmore`, on the same server. If the server is lost, they are lost too. In the admin area, open **Backups** and connect storage from another company. Every day a locked copy goes there, and every week the server downloads one and checks that it can be restored.

Keep these two things in a password manager. Without both, a lost server cannot be brought back in full:

- The **recovery code** that the Backups page shows once.
- The contents of `/etc/whitmore/env`. Saved email passwords, AI keys, two-step logins and identity documents cannot be read without it.

**Restore a nightly backup from this server:**

```
sudo systemctl stop whitmore
sudo mkdir -p /root/whitmore-before-restore
sudo sh -c 'mv /var/lib/whitmore/whitmore.db* /root/whitmore-before-restore/'
sudo install -o whitmore -g whitmore -m 600 /var/backups/whitmore/NAME-OF-BACKUP.db /var/lib/whitmore/whitmore.db
sudo systemctl start whitmore
```

**Restore an off-site backup, also on a new server:** On a new server, do steps 1 to 5 first. Then put your saved `/etc/whitmore/env` back in place of the new one. Have the storage details and the recovery code ready, and run:

```
sudo bash /opt/whitmore/app/deploy/restore-offsite.sh
```

It asks for the details, downloads and checks the copy, keeps the present database in `/root`, and starts the site again. Anything that happened after that copy was made is missing, so compare deposits and withdrawals with NOWPayments and your own wallet before you pay anyone.
