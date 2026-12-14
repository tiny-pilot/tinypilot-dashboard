# TinyPilot Dashboard

TinyPilot Dashboard brings your TinyPilot fleet together in one
self-hosted view. See screen previews, check device status, and open
the device you need without visiting each TinyPilot separately.

Dashboard is free and runs in Docker on infrastructure you control. It
does not send device data to TinyPilot.
[TinyPilot Cloud](https://tinypilot.cloud) is a fully-managed service
and has an available 30-day free trial.

## What it shows

- Your devices on one screen, eight per page, with a preview of the
  connected system. The preview is cached in the browser only.
- A status snapshot for each device: display resolution, streaming
  mode, software version, and network information.
- Encrypted storage for each device's API key.

## Requirements

- [Docker](https://docs.docker.com/get-docker/), including Docker
  Compose. Docker Desktop on macOS and Windows includes both. On
  Linux, install Docker Engine and the Compose plugin. If a Docker
  command says permission denied, run it with sudo.
- [Git](https://git-scm.com/downloads), for the install on your
  computer.
- TinyPilot Pro 3.5.0 or newer on each device. Update to 3.5.0 before
  you add the device. That release includes Automation, so you do not
  need an Automation License.
- An API key from each device, under **System → API Keys**.
- A path from the dashboard to each TinyPilot. The dashboard does not
  create that path. On a single LAN, you already have it. From a cloud
  VM, you create it. This guide uses
  [Tailscale](https://tailscale.com/).
  [ZeroTier](https://www.zerotier.com/),
  [NetBird](https://netbird.io/), and other private networks work the
  same way: join the dashboard and the TinyPilot devices to one
  network, then use the URL that network gives each device.

## Install on your computer

Use this when that computer can already reach your TinyPilot devices.
That is true when they are on the same LAN. It is also true on Linux
when the computer is on Tailscale with the devices.

Docker Desktop on macOS and Windows runs the container in a virtual
machine. That virtual machine is not on your Tailscale network, even
when the computer itself is. From Docker Desktop, use a LAN address
the container can reach.

1. Install Docker and start it. On macOS and Windows, open Docker
   Desktop and wait until it says Docker is running.
1. Open a terminal and run these commands to download the repository.

   ```bash
   git clone https://github.com/tiny-pilot/tinypilot-dashboard.git
   cd tinypilot-dashboard
   ```

1. Start the dashboard. The first start builds the image.

   ```bash
   docker compose up --detach
   ```

1. Open [http://localhost:8080](http://localhost:8080). Then
   [add a device](#add-a-device).

The dashboard listens on `127.0.0.1` only. Other computers cannot open
it. Leave it that way on a laptop.

To stop the dashboard, from the same folder:

```bash
docker compose down
```

`docker compose down` does not delete the `data/` folder.

To update, from the same folder:

```bash
git pull --ff-only
docker compose up --detach --build
```

## Install on a DigitalOcean VM

Use this when you want the dashboard running when your laptop is off.
A DigitalOcean VM is not on your office LAN, so it cannot open a
TinyPilot at the address you use there. This install puts the VM, each
TinyPilot, and your laptop on one private Tailscale network. Tailscale
calls that network a tailnet. All three have to join the same tailnet,
which means the same Tailscale account.

### Create your Tailscale network

Tailscale puts your machines on one private network. Put all three of
these on the same Tailscale account:

1. Each TinyPilot you want on the dashboard.
1. The DigitalOcean VM.
1. The laptop you use to open the dashboard.

A TinyPilot on a different Tailscale account is not on this network.
The dashboard cannot reach it.

1. Create a Tailscale account if you do not have one. Tailscale
   accounts are free for personal use.
1. Turn on HTTPS. Follow Tailscale's
   [Enabling HTTPS](https://tailscale.com/kb/1153/enabling-https).
   The setup script runs `tailscale serve` with nobody present. If
   HTTPS is off, that command stops and waits for a browser approval,
   and the dashboard does not get its `https://…ts.net` address.
   Machine names are published in a public certificate log. Do not use
   a machine name you need to keep private.
1. Create an auth key. Follow Tailscale's
   [Auth keys](https://tailscale.com/kb/1085/auth-keys).
   Use a one-off key. Leave Reusable and Ephemeral off. A one-off key
   can add only this VM, and Tailscale revokes it after the VM uses
   it. The TinyPilot devices and the laptop sign in through
   Tailscale's normal login, not this key.

### Add Tailscale to each TinyPilot

Update the device to TinyPilot Pro 3.5.0 or newer first. It needs a
working internet connection, and you need a way to open its web
interface once, which is usually the LAN address.

1. Open the TinyPilot web interface.
1. Go to **System → Networking → Tailscale**.
1. Click **Install**.
1. Click **Connect This Device to Your Tailscale Account**.
1. Log in on Tailscale's site. When Tailscale asks to add the device,
   click **Connect**.

Repeat for every TinyPilot you want on the dashboard. The same steps
are in
[How can I install and manage Tailscale on TinyPilot?](https://docs.tinypilotkvm.com/article/48-how-can-i-install-and-manage-tailscale-on-tinypilot).

### Create the VM

The VM installs the dashboard and joins Tailscale from
[`deploy/cloud-init.sh`](deploy/cloud-init.sh).

1. On the Droplets page, click **Create Droplet**. This opens the
   form. Follow DigitalOcean's
   [How to create a Droplet](https://docs.digitalocean.com/products/droplets/how-to/create/).
1. Select the current Ubuntu LTS and 1 GB of RAM.
1. Add an SSH key. The later login steps use that key. Follow
   DigitalOcean's
   [How to add SSH keys](https://docs.digitalocean.com/products/droplets/how-to/add-ssh-keys/).
1. Under **Additional options**, paste the script into **Startup
   scripts**. Open `deploy/cloud-init.sh`, set the auth key at the
   top, and paste the whole file. You cannot change that script after
   the droplet is created. Follow DigitalOcean's
   [How to provide user data](https://docs.digitalocean.com/products/droplets/how-to/provide-user-data/).

   ```bash
   TAILSCALE_AUTH_KEY="tskey-auth-xxxxxxxx"
   ```

1. Set the droplet name. That name is the first label of the dashboard
   address. A name of `office-dashboard` is served at
   `https://office-dashboard.tailNNNN.ts.net`. The `tailNNNN.ts.net`
   part is your tailnet DNS name from the Tailscale DNS page. Copy the
   address from the machines list if Tailscale adjusts the name.
1. Click **Create Droplet**. The first boot installs Docker, builds
   the dashboard image, joins Tailscale, and publishes the page with
   `tailscale serve`. Allow about 3 minutes.

The script does not open port 8080 on the public internet. Open the
`https://…ts.net` address from the laptop that joined the same
Tailscale account. Tailscale provides the certificate.

When the VM appears in the
[machines list](https://login.tailscale.com/admin/machines), the page
is ready. Tailscale has revoked the one-off key. The VM stays
connected. DigitalOcean keeps the script you paste, and you cannot
edit it after the droplet is created. If the VM never appears, revoke
the key yourself so that stored copy cannot add a machine.

Tailscale signs a device out after 180 days unless you turn key expiry
off. Do that for the VM and each TinyPilot. Tailscale's guide is
[Key expiry](https://tailscale.com/kb/1028/key-expiry).

You can SSH to the droplet with the key you added to DigitalOcean.
The setup script also enables Tailscale SSH.

### Add Tailscale to your laptop

1. Install Tailscale from [Tailscale's download page](https://tailscale.com/download).
1. Log in to the same account as the TinyPilot devices and the VM.
1. Open the dashboard address from the previous section. Then
   [add a device](#add-a-device).

If the page does not load, confirm that the laptop, the VM, and the
TinyPilot all show as connected in the Tailscale machines list.

### If you leave the auth key blank

With `TAILSCALE_AUTH_KEY` empty, the script skips Tailscale. The
dashboard listens only on the VM's localhost. From your laptop:

```bash
ssh -L 8081:localhost:8080 root@<droplet-ip>
```

Leave that terminal open, and open
[http://localhost:8081](http://localhost:8081). Port 8081 leaves port
8080 free if a dashboard is already running on your computer.

That tunnel opens the dashboard. It does not connect the VM to your
TinyPilot devices. The VM still needs Tailscale, or another private
network, before it can open a device that is not on the VM's own LAN.
To add
Tailscale later, SSH to the VM and run the Tailscale commands at the
end of `deploy/cloud-init.sh` with your auth key.

### ZeroTier, NetBird, and other networks

ZeroTier, NetBird, and other private networks can replace Tailscale.
The setup is the same: the TinyPilot devices, the VM, and your laptop
join one network, and you add each device by the URL you already use
on that network. This guide does not cover those installers. The setup
script installs Tailscale only, and it publishes the page with
`tailscale serve`. Another network needs its own way to reach the
dashboard on the VM without opening port 8080 on the public internet.

### Updates

The VM updates the dashboard every day at 03:00 in the VM's timezone.
A new Ubuntu droplet uses UTC. The page is unavailable for about 30
seconds while the new image builds.

To update immediately, SSH to the VM and run:

```bash
sudo /usr/local/bin/tinypilot-dashboard-update
```

## Add a device

Open the dashboard. With no devices yet, it shows **Add a TinyPilot
device**. Otherwise, click **Add a device**.

| Field | What to enter |
| --- | --- |
| Friendly name | A name you will recognize, such as `Rack A`. |
| TinyPilot device URL | The URL you already use to open that TinyPilot. |
| API key | A key from that device, under **System → API Keys**. |

Use the same URL you type into the browser, including `https://`.
A LAN address, a Tailscale address, or any other address is fine, as
long as the computer running the dashboard can open it.

- On your LAN, that is often `https://192.168.1.50`, or another
  address you already use.
- On Tailscale, use the device's Tailscale IP from the machines
  list, such as `https://100.x.y.z`. A `…ts.net` name also works when
  the dashboard host can resolve it.
- A name like `https://tinypilot.local` works only when the dashboard
  host can resolve it. A cloud VM cannot resolve `.local` names from
  your office. Use the Tailscale address instead.

The dashboard opens that URL itself. An address that works on your
laptop is not enough when the dashboard is on a different machine.

Click **Add device**. The card loads a screenshot. Click **Show device
info** for the device's status, **Replace API key**, and **Remove
device**.

To change the name later, click the name on the card. To replace a
key, click **Show device info**, then **Replace API key**. Create the
new key on the device under **System → API Keys**.

## Back up the dashboard

Copy the whole `data/` directory. You need both `dashboard.sqlite` and
`secret.key`. Without `secret.key`, the saved API keys cannot be read.

- On your computer, `data/` is inside the repository directory, next
  to `docker-compose.yml`.
- On the DigitalOcean VM, the directory is
  `/opt/tinypilot-dashboard/data`. From your laptop:

  ```bash
  scp -r root@<droplet-ip>:/opt/tinypilot-dashboard/data ./dashboard-backup
  ```

Live previews are not in that directory. The browser keeps the last
image for each device.

To restore, stop the dashboard, put `data/` back in the same place,
and start it again.

## Security

The dashboard does not ask visitors to log in. Anyone who can open the
page can add devices, remove them, and view their screens. Run it on a
network you trust.

On your computer, the page is bound to localhost. On the DigitalOcean
install, port 8080 stays closed on the public internet, and the page
is published through Tailscale. Do not port-forward port 8080.

TinyPilot devices ship with a self-signed HTTPS certificate. The
dashboard accepts that certificate so a device works on first add.
Keep the dashboard and the devices on a network you control.

API keys are encrypted in `data/`. Anyone who copies that directory,
including `secret.key`, can read the keys.

## Troubleshooting

**A device stays offline.** On the computer or VM that runs the
dashboard, request the URL you entered:

```bash
curl --insecure --head 'https://100.x.y.z'
```

A line that starts with `HTTP` means the host reached the device. A
timeout, or `Could not resolve host`, means it did not. On Tailscale,
confirm the TinyPilot and the dashboard host are on the same account.

On Docker Desktop, that command runs on the Mac or Windows computer,
not in the container. A success there does not mean the dashboard can
open the address. Use a LAN address the container can reach, or the
DigitalOcean install.

If the URL works in your laptop's browser but the card stays offline,
and the dashboard is not on that laptop, the name is resolving only
on the laptop. Add the device with the Tailscale IP,
`https://100.x.y.z`.

**A `.local` name fails.** The dashboard host cannot resolve it. A
cloud VM cannot resolve `.local` names from your office. Use the
device's IP address, or its Tailscale address.

**A card says HTTP 401 or 403.** The dashboard does not test the key
when you add a device. Create a new key under **System → API Keys**,
then click **Show device info**, then **Replace API key**.

**The page looks old after an update.** Hard-refresh the browser
(Cmd-Shift-R or Ctrl-Shift-R). If it is still old, from the repository
directory run:

```bash
git pull --ff-only
docker compose up --detach --build
```

On the VM, run `sudo /usr/local/bin/tinypilot-dashboard-update`
instead. Restarting without `--build` keeps the image that is already
on disk.

## Help

For dashboard bugs and notes on this install guide, open a
[GitHub issue](https://github.com/tiny-pilot/tinypilot-dashboard/issues).

Questions about a TinyPilot device go through your usual TinyPilot
support channel.

## For developers

The TinyPilot APIs this dashboard calls are published online:

- [TinyPilot Web API](https://tinypilotkvm.com/pages/tinypilot-web-api)
- [TinyPilot REST API](https://tinypilotkvm.com/pages/tinypilot-rest-api)

## License

MIT. See [`LICENSE`](LICENSE) and
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
