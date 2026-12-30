# Set up Meta

1. In [Meta for Developers](https://developers.facebook.com/apps), create an app with WhatsApp and add your number.
   Meta's test number only reaches phones you add to its list of recipients, and needs step 2 as well.
   [No spare number?](#no-spare-number) Meta may give you one.
2. Add a payment method, because Meta charges for these messages. In the business settings, fill in the legal name,
   country and website, and start the business verification. [Why this comes first](#a-new-business-has-to-wait).
3. Copy the phone number ID and the WhatsApp Business account ID from the app's WhatsApp setup page. Meta now calls the
   second one the **Messaging account**: it holds the templates, while the WhatsApp account holds the number.
4. Create a system user and give it access to three things: the app, the WhatsApp account and the Messaging account.
   Create its token with `whatsapp_business_messaging` and `whatsapp_business_management`. The token on the
   getting-started page is short-lived. Take the longest expiry Meta offers, and note the date if there is one: sign-in
   stops that day. If several Messaging accounts share your number, let the token reach only one of them.
5. Run `npm install whatsapp-otp-kit` (or `yarn add`), fill in `.env`, then let the package create the template and
   check the rest:

```dotenv
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_ACCESS_TOKEN=
WHATSAPP_BUSINESS_ACCOUNT_ID=
WHATSAPP_OTP_TEMPLATE=login_code
# Only for the commands below. Your app names one of them as `template.language`
WHATSAPP_OTP_LANGUAGES=en_US,tr
# Paste what `npx whatsapp-otp-kit secret` prints
WHATSAPP_OTP_SECRET=
# For the dashboard. Run the same command again and paste its answer: in a password of your own, a # or a quote could
# cut it short
WHATSAPP_OTP_PANEL_PASSWORD=
```

```sh
npx whatsapp-otp-kit setup --env .env    # asks before it creates anything
npx whatsapp-otp-kit doctor --env .env   # any time later
npx whatsapp-otp-kit send YOUR_NUMBER --env .env   # one real code, to your own phone
```

`doctor` ends with a verdict: ready, not ready yet, or what to fix. Its exit code is 0, 2 or 1. A line that says
`SKIPPED` could not be checked or deserves a look, and says why. Where nobody can type, such as in CI, add `--yes` to
`setup`. `send` tests the way to your phone; to try the whole sign-in, use the
[example server](https://github.com/mustafacagri/whatsapp-otp-kit/tree/main/examples/express).

If `doctor` calls the sender `pending` or `disconnected`, the number is not registered for sending yet:
[register it](https://developers.facebook.com/docs/whatsapp/cloud-api/reference/registration) with a PIN of your choice,
or with the one it has, if two-step verification is already on. If it says `banned` or `restricted`, WhatsApp Manager
tells why.

Node does not read `.env` by itself: start your app with `node --env-file=.env server.js`, or use your framework's way.
A variable that your shell already has wins there, while the commands above prefer the file.

Began with Meta's test number? [Moving to your own](production.md#from-metas-test-number-to-your-own) needs a new
database file.

Three things Meta decides, not this package: people must have [agreed](https://whatsappbusiness.com/policy/) to hear
from you on WhatsApp, a new business can only message a
[limited number of people](https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits) a
day, and some industries are not allowed at all.

## No spare number?

A number that is in use in a WhatsApp app cannot simply be added too. Under **Production setup → Register your WhatsApp
phone number**, some businesses can choose **Use a display name with a virtual number instead**. Meta then gives them a
+1 555 number, which needs no SIM card and no text message.
[Meta says](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/overview) that it
works like any other, but sends only 5 messages a day until the display name is approved.

It comes with a WhatsApp Business account of its own, so three things start again:

- the two ids in `.env`;
- the token: the one from the test page does not reach the new account, the one under **Production setup → Send
  message** does;
- the payment method, which belongs to one account. Give it a few minutes: a code we sent right after adding the card
  was accepted by Meta and never arrived, and the same number got the next one.

## A new business has to wait

Meta does not let every new account create the template for codes. `setup` then says `(10)`, and nothing in this package
or in your code can change that. Meta does not document the rule. Providers such as
[360dialog](https://docs.360dialog.com/docs/resources/authentication-messages) name two conditions: a verified business
and a [messaging limit](https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits) of
2,000, where new businesses begin at 250. Verification is one way to raise the limit, but Meta decides, and may ask for
documents that carry the legal name.

In December 2026, a verified business was still refused in the account of Meta's test number. With a number of its own
its limit was 2,000, and the same template was approved within seconds. So add your own number before you wait.

`doctor` prints what Meta says is still missing. Start early, and build with the [local demo](../README.md) or
[`createTestWhatsAppOtp`](reference.md) in the meantime.

[Letting visitors write to you](reference.md#startinbound-and-checkinbound) needs no template, so it does not have to
wait for this. It needs a number of your own that is connected to the Cloud API, a published app and
[the webhook](dashboard.md#the-webhook). `setup`, `doctor` and `send` are about codes that you send, so such a site can
skip them.
