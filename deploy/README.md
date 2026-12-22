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

## 3. Let the server read the code

This makes a key that can only read this one repository.

```
sudo apt-get update && sudo apt-get install -y git openssh-client
sudo test -f /root/.ssh/whitmore || sudo ssh-keygen -t ed25519 -N "" -C whitmore-server -f /root/.ssh/whitmore
sudo cat /root/.ssh/whitmore.pub
```

Copy the line that starts with `ssh-ed25519`. On GitHub, open the repository, then **Settings, Deploy keys, Add deploy key**. Paste it, leave "Allow write access" **unticked**, and save. This line is public, so it is fine to copy.

## 4. Download the code

```
sudo mkdir -p /opt/whitmore
sudo git clone -c core.sshCommand="ssh -i /root/.ssh/whitmore -o IdentitiesOnly=yes" git@github.com:codexofflineofficemaster/whitmoredigitalcapital.git /opt/whitmore/app
```

The first time, it asks if you trust github.com. Check that the fingerprint matches [GitHub's published list](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints), then type `yes`.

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

**Keep a copy somewhere else.** Nightly backups are in `/var/backups/whitmore`, on the same server. If the server is lost, they are lost too. Turn on your hosting company's server backups or snapshots. Also save the contents of `/etc/whitmore/env` in a password manager, because saved email passwords, AI keys and two-step logins cannot be read without it.

**Restore a backup:**

```
sudo systemctl stop whitmore
sudo mkdir -p /root/whitmore-before-restore
sudo sh -c 'mv /var/lib/whitmore/whitmore.db* /root/whitmore-before-restore/'
sudo install -o whitmore -g whitmore -m 600 /var/backups/whitmore/NAME-OF-BACKUP.db /var/lib/whitmore/whitmore.db
sudo systemctl start whitmore
```
