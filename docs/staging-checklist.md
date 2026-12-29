# Staging checklist

Run this on a preview or production-mode build against staging, on a phone-sized screen (390 px wide), before each release.

**Setup:**
- Use two verified accounts: A (with a listing that has passed review) and B. Neither should have blocked the other.
- Do the screen-reader checks with VoiceOver (iOS) or TalkBack (Android).
- Tick a flow only when it behaves as written.

## 1. Sign-in and account

- [ ] **Sign up** with a new email. The code arrives, a correct code signs you in and opens onboarding.
- [ ] **Wrong codes:**
  - a wrong code says "That code doesn't work";
  - an expired one says "That code has expired".
- [ ] **Sign-in:**
  - a wrong password says "That email and password don't match";
  - an unknown email offers to create an account.
- [ ] **Forgot password:** the code arrives, and the new password works afterwards.
- [ ] **Onboarding and settings save.** Signing out ends the session, and a member page then asks you to sign in.
- [ ] **Profile photo:** add one in Settings. It shows there, on your profile and on your listings. Remove it, and your initials show.
- [ ] **Notification choices:** in Settings, untick "Deals by email" and reload. It stays unticked.
- [ ] Screen reader: the code field reads as one field, and nothing submits on its own.

## 2. Discovery

- [ ] **Home and Explore:**
  - real listings load;
  - filters change the results and stay in the URL;
  - "Load more" pages without repeats.
- [ ] **Search suggestions** appear as you type.
- [ ] **Sort by** "Price: low to high" and "Price: high to low" reorders the results, and the count says so. The choice stays in the URL.
- [ ] **City filter:** shown only when there's more than one city. Choosing a city narrows the areas.
- [ ] **A listing page** shows its photos and defects, and the seller with a link to their profile.
- [ ] **A listing for the owner** says "Listed on behalf of the owner".
- [ ] **A missing photo** shows "Photo unavailable", never a banner image.
- [ ] Screen reader:
  - the gallery reads "Photo 2 of 3";
  - defects are read before "Make an offer".

## 3. Selling

- [ ] **Create a draft with a photo.** It saves as you go and survives a reload.
- [ ] **"Do you own this item?"** must be answered. "I'm selling it for the owner" shows on the preview.
- [ ] **Publish:**
  - the listing goes to review;
  - a published listing opens read-only.
- [ ] **Close and renew:** close a listing; renew one that has ended (renewing always uses Quick Sell).
- [ ] **A photo over 5 MB after resizing** is refused on its tile, with the reason.

## 4. Offers (A lists, B offers)

- [ ] **The whole round:** B sends a cash offer; A counters; B accepts. The deal opens for both.
- [ ] **B withdraws** an offer, and A declines another. Both show the closed state.
- [ ] **A change that crosses** the other person's counter says the terms changed, and shows the latest version.
- [ ] **A swap offer** with an offer-only item, including adding the item with a photo.
- [ ] Screen reader:
  - each composer step's heading is announced;
  - the "who pays whom" sentence is read in full.

## 5. Deals, reviews and reports

- [ ] **Completing:** both people confirm their side, the deal reaches "Exchange completed", and each confirmation shows for both.
- [ ] **Both review once.** A second review isn't offered.
- [ ] **Cancel:** before anyone confirms, cancelling asks first, then releases both items.
- [ ] **Report a problem:** the deal shows "Under review", and confirming is paused.
- [ ] **Report a listing:**
  - the reasons fit it;
  - a second report says "You already reported this".
- [ ] Screen reader:
  - each confirmation checkbox reads its whole statement;
  - the danger notice is read first.

## 6. Messages and notifications

- [ ] **"Message …"** from an offer opens that conversation.
- [ ] **Sending:**
  - a message shows "Sending…", then "Sent";
  - the other person sees it within a few seconds.
- [ ] **Offer cards:** the offer's versions show as cards in the thread, and "Offer accepted" links to the deal.
- [ ] **Unread counts:**
  - the header badges count unread messages and alerts;
  - opening a thread clears its count.
- [ ] **Alerts:**
  - offer, deal and message alerts open the right page;
  - listing alerts open My listings;
  - "Mark all read" clears the badge at once.
- [ ] Screen reader:
  - new messages from the other person are announced politely;
  - each status badge is read as text.

## 7. Saved, feed and blocks

- [ ] **Saved:**
  - save a listing and a post;
  - both show in Saved and stay after a reload;
  - unsaving removes them at once.
- [ ] **Feed:**
  - A shares an active listing with a caption, and B sees the post;
  - B comments and replies, and "Load more" pages without repeats.
- [ ] **Reports:** B reports A's post, and a comment. The comment's report form says "We’ll send this to moderators with the post it’s on."
- [ ] **Blocks:**
  - B blocks A from A's profile;
  - A's posts and comments disappear for B;
  - A shows in Settings with Unblock.
- [ ] Screen reader:
  - each Save button reads "Save" or "Saved" with its pressed state;
  - each notification choice reads its row and channel, e.g. "Offers by email".

## 8. Production build

- [ ] `npm run check:prod` passes.
- [ ] A production deployment shows no "Sample data" button and loads no mock worker (DevTools → Application → Service workers).
- [ ] No hidden area (promoted listings, meetings, appeals) is reachable by its address.
