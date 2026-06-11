# Install in Claude Desktop (5 minutes)

This puts your Geotab fleet data into Claude Desktop chat. One file, no technical setup.

Before you start: create the Geotab API user if you haven't yet. See [GEOTAB-API-USER.md](GEOTAB-API-USER.md). You need three values from that: database, username, password.

## Install

1. Download **geotab-fleet.mcpb** from the Releases page of this repo
2. Double-click the downloaded file. Claude Desktop opens and shows the extension install screen
   - If double-clicking doesn't open Claude: open Claude Desktop, go to **Settings > Extensions**, and drag the file into that window
3. Click **Install**
4. Claude asks for your settings:
   - **Geotab server:** leave as `my.geotab.com` unless your MyGeotab address shows something different
   - **Database (company name):** from your MyGeotab web address
   - **API user email** and **password:** the user you created
5. Save and make sure the extension is enabled

Your password is stored in your computer's keychain, not in a file.

## Test it

Open a new chat and ask:

> Run a Geotab connection check

You should get back your server, database and vehicle count. Then try the fun one:

> Where are all our vehicles right now?

## If something fails

The error messages tell you what to fix. The common ones:

- **"Geotab rejected the login"**: one of the three values is wrong. Database is the company name in your MyGeotab URL, not your email domain. Re-enter all three in Settings > Extensions > Geotab Fleet
- **"Could not find that database"**: the database name has a typo
- **"The login works but this API user cannot see any vehicles"**: in MyGeotab, the API user's data access/group does not cover your vehicles. Ask your Geotab admin to widen it
- **Password expired**: log in to MyGeotab once as the API user, set a new password, update it in the extension settings

## Good to know

- This works in Claude Desktop chat and Claude Code. Cowork needs the hosted version instead: [INSTALL-COWORK.md](INSTALL-COWORK.md)
- Everything is read-only. The connector cannot change anything in Geotab
- To remove it: Settings > Extensions > Geotab Fleet > uninstall. To cut access entirely, deactivate the API user in MyGeotab
