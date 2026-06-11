# Create the Geotab API user (5 minutes)

The connector logs in to Geotab with its own user, not yours. That way it only sees what you let it see, and you can switch it off any time by deactivating that user.

You need MyGeotab admin access for this (whoever manages your Geotab account).

## Steps

1. Log in to MyGeotab as an administrator
2. Go to **Administration** then **Users** (sometimes shown as People > Users)
3. Click **Add** to create a new user
4. Fill in:
   - **User (email):** something recognisable like `claude-api@yourcompany.com`. It does not need to be a real mailbox
   - **First/last name:** e.g. "Claude" / "Connector"
   - **Security clearance:** **View only**. This is the important one. View only means the user can read fleet data but cannot change anything
   - **Data access / groups:** leave as the whole company unless you only want certain vehicles visible to Claude
5. Set a strong password (use a password generator, 20+ characters)
6. **Turn OFF "force password change on next login"** if your MyGeotab shows that option. If it stays on, the API login fails until someone logs in manually and changes it
7. Save

## Write these three values down

You'll paste them into the connector setup:

| Value | Where to find it |
|---|---|
| Database | The company name in your MyGeotab web address, e.g. `my.geotab.com/yourcompany` means the database is `yourcompany` |
| Username | The email you just created |
| Password | The password you just set |

## To revoke access later

Administration > Users > select the API user > deactivate (or change its password). The connector stops working immediately.
