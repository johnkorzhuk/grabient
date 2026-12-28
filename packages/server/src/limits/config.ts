/* Every limit: how many requests it allows in its window of seconds.
   - site: a ceiling for the whole site, counted under one fixed key. An isolate that has seen it refused refuses at
     once, before asking anyone.
   - local: counted in each isolate alone and never asked of the Durable Object. It stops one client's burst for
     nothing, while the durable limits beside it hold across isolates.
   - work: liking and making. On staging, where contributors and their agents work before it reaches production, an
     admin's check is `scaled` and allows STAGING_WORK_SCALE times as much (writes.ts workChecks).
   - lease: taken from the Durable Object in blocks of one, then twice the last, up to this many. An isolate asks once
     per block while fewer requests than a block come during one ask; each that comes while a block's ask is out asks
     for its own unit, so a burst into one isolate asks about as often as it counts. The limit can refuse early by at
     most the blocks isolates hold unspent.
   - kept: an isolate's own count that must last its window, remembered apart from the burst counts that come and go.
   - fixed: such a count under a few fixed identifiers, remembered with the site's ceilings, where no stream of new
     addresses or accounts can push it out. */

export interface Limit {
  requests: number;
  window: number;
  site?: true;
  local?: true;
  work?: true;
  lease?: number;
  kept?: true;
  fixed?: true;
}

export const LIMITS = {
  // An account's hearts and the site's day. A like of a palette the gallery lacks adds it there, so these also bound how
  // many palettes join the gallery. An app's save counts against the account like a heart, then against the apps' day.
  toggleLike: { requests: 20, window: 60, local: true, work: true },
  toggleLikeDaily: { requests: 1000, window: 86400, work: true, lease: 8 },
  likesDaily: { requests: 20000, window: 86400, site: true, work: true, lease: 20 },
  mcpLikesDaily: { requests: 5000, window: 86400, site: true, work: true, lease: 10 },
  // An app's saves of palettes new to the site join the public gallery unreviewed: fifty a day, staging included.
  mcpPublishDaily: { requests: 50, window: 86400 },
  contactForm: { requests: 5, window: 600 },
  // Email Service bills per message past the month's allowance. Each kind of email has the site's hour and day, each
  // inbox a few a day, and each address asking a few in ten minutes. Deletion mail counts apart from sign-in, so a
  // flood of sign-in requests never stops an account from being deleted.
  magicLinkGlobal: { requests: 50, window: 3600, site: true },
  magicLinkDaily: { requests: 300, window: 86400, site: true },
  deletionEmail: { requests: 50, window: 86400, site: true },
  emailRecipient: { requests: 6, window: 86400 },
  emailAsk: { requests: 5, window: 600 },
  contactGlobal: { requests: 20, window: 3600, site: true },
  contactDaily: { requests: 50, window: 86400, site: true },
  // The newsletter bills per email through Resend. An account's own choice and a link subscribing again are counted in
  // the isolate alone, so the newsletter can be ended while the Durable Object cannot answer.
  newsletterDaily: { requests: 5000, window: 86400, site: true },
  newsletterTest: { requests: 5, window: 3600 },
  newsletterChoice: { requests: 60, window: 60, local: true },
  newsletterBack: { requests: 10, window: 3600, local: true },
  // Sign-in with Google, a code and signing out write nothing before a sign-in completes, so the isolate counts them.
  authPost: { requests: 30, window: 60, local: true },
  // The session check, a sign-in link opened, Google's way back.
  authRead: { requests: 120, window: 60, local: true },
  // The app reviewers' password sign-in: each try for their address hashes a password.
  passwordSignIn: { requests: 10, window: 600 },
  passwordSignInDaily: { requests: 500, window: 86400, site: true },
  // The account search, per account and for the site's day of paid work.
  searchAccount: { requests: 30, window: 60 },
  searchAccountDaily: { requests: 1000, window: 86400 },
  searchBudget: { requests: 20000, window: 86400, site: true, lease: 20 },
  // Search words the vocabulary does not know cost an embedding each, per address (per account for an app) and for
  // the day; apps have a day of their own, so they never spend the visitors'. Nor does a page loaded, an agent's read
  // or a program's spend the readers' (searchModelReaders: what a page of the site's asks by its script,
  // apps/web/src/server/search/model.ts). Every other search counts against searchModelBudget, as all did before:
  // programs loading the search's addresses spent it on five days of October and on 5 Dec 2026, about 16,000
  // embeddings that day, where readers count about a hundred searches a day. An embedding is under a hundredth of a
  // Workers AI neuron (0.0085 measured), and counting an address's first of the day costs about fifteen times that,
  // so either day spent whole is about 170 of the 10,000 neurons a day the plan includes and under three cents of
  // the limiter.
  searchModel: { requests: 20, window: 60, local: true },
  searchModelDaily: { requests: 300, window: 86400, lease: 4 },
  searchModelBudget: { requests: 20000, window: 86400, site: true, lease: 20 },
  searchModelReaders: { requests: 20000, window: 86400, site: true, lease: 20 },
  searchModelApps: { requests: 10000, window: 86400, site: true, lease: 20 },
  // The same embeddings for an app nobody is signed in to (the MCP server's open door, mcpOpen below): the address by
  // searchModel and searchModelDaily, then a day of their own, so they spend neither the visitors' nor the accounts'.
  searchModelOpen: { requests: 5000, window: 86400, site: true, lease: 20 },
  // A picture no cache held, per address and for the site's day; a large one costs several times as much.
  imageRender: { requests: 60, window: 60, local: true },
  imageRenderDaily: { requests: 20000, window: 86400, site: true, lease: 20 },
  // The crawlers Cloudflare verifies and the apps that preview a posted link draw against days of their own, so a
  // scraper that spends everyone's day never leaves a search result or a shared link without its picture.
  imageVerifiedDaily: { requests: 40000, window: 86400, site: true, lease: 20 },
  imagePreviewDaily: { requests: 10000, window: 86400, site: true, lease: 5 },
  largeImageDaily: { requests: 2000, window: 86400, site: true, lease: 5 },
  // The glass's first frame no cache held (apps/web/src/server/images/still.ts), which a palette's page paints until
  // the glass plays: about two seconds of CPU each, drawn once a still and kept, so a day is the new stills its pages
  // showed. Five thousand keep a day of them under about twenty cents however it is pressed; past them a page shows
  // the still's colors alone until the glass plays.
  stillRenderDaily: { requests: 5000, window: 86400, site: true, lease: 20 },
  // A vector effect's still as a picture no cache held (apps/web/src/server/images/fx-picture.ts: the aurora's), which a
  // page's first screen and a list's cards show: about half a second of CPU each, drawn once a palette and look and
  // kept, so a day is the new ones the lists showed. Ten thousand keep a day of them under about eleven cents however
  // it is pressed; past them a card shows nothing under it until the day turns.
  fxStillRenderDaily: { requests: 10000, window: 86400, site: true, lease: 20 },
  // A palette's clip no cache holds, drawn in parts (apps/web/src/server/images/video.ts): up to about 25 seconds of
  // CPU here, perhaps twice that on Cloudflare's machines. Clips are a preview: production draws them for admins
  // alone, and staging for anyone, though only the few people its owner links to use it, so an address has five an
  // hour and the site's day thirty, at most about 25 minutes of CPU (a few cents) however it is pressed. A clip has
  // one drawing at a time, for a minute, about as long as the longest runs: an asker who finds it taken waits for the
  // clip, an admin too, though no other allowance holds an admin.
  videoRender: { requests: 5, window: 3600 },
  videoClip: { requests: 1, window: 60 },
  videoRenderDaily: { requests: 30, window: 86400, site: true, lease: 2 },
  avatarUpload: { requests: 10, window: 3600 },
  avatarUploadDaily: { requests: 500, window: 86400, site: true },
  usernameCheck: { requests: 120, window: 3600 },
  usernameWrite: { requests: 10, window: 3600 },
  // Llama and Clef judging a name as it is saved and before it is shown on palettes, about eleven Workers AI neurons
  // each, per account by the hour and the day and for the site's day, which stays a few cents however it is pressed.
  usernameScreen: { requests: 10, window: 3600 },
  usernameScreenAccountDaily: { requests: 20, window: 86400 },
  usernameScreenDaily: { requests: 2000, window: 86400, site: true, lease: 5 },
  // Settings' switch for that name, which reads and writes a row
  creditChoice: { requests: 60, window: 60, local: true },
  // A client document Grabient keeps no copy of: the Worker fetches it from wherever its address points.
  cimdFetch: { requests: 20, window: 60, local: true },
  // An app registering itself writes a client, kept a year, for anyone who asks.
  oauthRegister: { requests: 30, window: 3600 },
  oauthRegisterDaily: { requests: 5000, window: 86400, site: true, lease: 10 },
  oauthToken: { requests: 120, window: 60, local: true },
  // A refresh rewrites its grant and writes a token: the grant's day, its account's, then the site's. An app in use
  // refreshes once in fourteen days, so a refused refresh leaves the token it holds working.
  oauthRefreshGrant: { requests: 48, window: 86400 },
  oauthRefreshAccount: { requests: 500, window: 86400 },
  oauthRefreshDaily: { requests: 100000, window: 86400, site: true, lease: 50 },
  // A consent begun writes a transaction, and its answer a grant and a code: the account's day, then the site's.
  oauthConsentAccount: { requests: 50, window: 86400 },
  oauthConsentDaily: { requests: 5000, window: 86400, site: true, lease: 10 },
  // Settings reading or ending an account's connected apps: every request in the isolate, and each that reads KV (a
  // read per grant) by the account's day.
  connections: { requests: 60, window: 60, local: true },
  connectionsDaily: { requests: 300, window: 86400 },
  // The account MCP server's tool calls: per account by the minute and the day, then the site's day. An admin's app is
  // a contributor's agent at work and has allowances of its own.
  mcpAccount: { requests: 120, window: 60, local: true },
  mcpAccountDaily: { requests: 5000, window: 86400, lease: 32 },
  mcpAccountBudget: { requests: 500000, window: 86400, site: true, lease: 50 },
  // The same server's other requests, which apps send every turn: an account's first two hundred a day are counted by
  // the isolate alone (mcpListLimits), past them its day is counted in blocks.
  mcpList: { requests: 600, window: 60, local: true },
  mcpListFree: { requests: 200, window: 86400, local: true, kept: true },
  mcpListDaily: { requests: 20000, window: 86400, lease: 64 },
  /* The same server's open tools, called with nobody signed in (apps/web/src/server/mcp/open.ts). An address has its
     minute in the isolate and its day; every address together has ten minutes, which pace the door so that no one loop
     spends its day at once or lands on the database in one burst, and the site's day, which is what the door can
     cost however it is pressed. The site's ten minutes and day are asked together before the tool runs, in one ask of
     one object that takes both or neither, so no burst, no stream of new addresses and no new isolate runs past
     either; they are counted one by one, never in blocks, since a block an isolate held would be calls the object
     could not refuse. The address's day is counted after the answer. An app whose servers carry everyone's calls
     from a few addresses (Claude's) counts against the site's allowances alone.

     What a call costs at list prices, measured: about 13 ms of CPU on the tools' average (1 Nov 2026), a color search
     about twice a word search and 0.3 s the first in an isolate; a few hundred rows read, up to the gallery's length
     for a page deep in it, which is why the door lists only the gallery's first thousand (tools/account.ts); and an
     ask or two of the limiter. That is $2 to $3.50 a million calls as apps use the tools and about $10 were every
     call the costliest kind, so the day spent whole every day of a month is about $2 as used and about $6 at the
     worst. Past an allowance a call is told so in words and how to sign in, where the account's own allowances
     count, at the cost of the refusal a request without a token always had.

     Every deploy but production has a tenth of the day (mcpOpenTrial): a second whole day on the same bill would buy
     nothing. Staging and its Previews count against one limiter (apps/web/cloudflare.config.ts), so the tenth is
     theirs together and a Preview's door spends staging's day, while the mcp-open flag is each database's own:
     shutting staging's door leaves the Previews' open. The door's other requests (connecting, listing) cost about
     what the refusal they replaced did: an address's minute. The alert that the day ran out is sent once in a day by
     its own count, whichever isolates meet the refusal first. */
  mcpOpen: { requests: 60, window: 60, local: true },
  mcpOpenDaily: { requests: 1000, window: 86400, lease: 16 },
  mcpOpenBurst: { requests: 500, window: 600, site: true },
  mcpOpenBudget: { requests: 20000, window: 86400, site: true },
  mcpOpenTrial: { requests: 2000, window: 86400, site: true },
  mcpOpenList: { requests: 300, window: 60, local: true },
  mcpOpenAlert: { requests: 1, window: 86400 },
  mcpAdmin: { requests: 1200, window: 60, local: true },
  mcpAdminDaily: { requests: 100000, window: 86400, lease: 64 },
  mcpAdminItemsDay: { requests: 100000, window: 86400 },
  // A token the OAuth library looks up and does not find, per address: past these a minute, its tokens are refused
  // before the lookup's KV read.
  mcpChallenge: { requests: 120, window: 60, local: true },
  // Collection writes per account by the hour and the day, the site's day, and the apps' own day.
  collectionWrite: { requests: 30, window: 3600, work: true },
  collectionWriteDaily: { requests: 100, window: 86400, work: true },
  collectionWritesSite: { requests: 2000, window: 86400, site: true, work: true, lease: 5 },
  mcpCollectionWritesSite: { requests: 5000, window: 86400, site: true, work: true, lease: 5 },
  fitVote: { requests: 120, window: 3600, work: true },
  fitVoteDaily: { requests: 500, window: 86400, work: true },
  // A vote on whether a palette fits a search: the account's by the fit votes above, then the site's day.
  searchVotesSite: { requests: 20000, window: 86400, site: true, work: true, lease: 20 },
  // An admin's curation, a chore of dozens in an hour.
  curation: { requests: 600, window: 3600, work: true },
  // Palettes taken out of an account's own collections, and put back with an undo.
  collectionItems: { requests: 300, window: 3600, work: true },
  collectionItemsDaily: { requests: 500, window: 86400, work: true },
  // A search counted for the Popular tags: an address's hour, the same words once a day, then the site's day.
  searchCount: { requests: 30, window: 3600, local: true },
  searchCountOnce: { requests: 1, window: 86400, local: true },
  searchCountDaily: { requests: 20000, window: 86400, site: true, lease: 20 },
  // A public palette used, counted for seeding: each counted use writes a row.
  paletteUse: { requests: 300, window: 3600, local: true },
  paletteUseOnce: { requests: 1, window: 86400, local: true },
  paletteUseDaily: { requests: 50000, window: 86400, site: true, lease: 50 },
  // The palettes of a collection's page an address had on screen, then the site's day of them (about 8,000 in Dec 2026).
  paletteSeen: { requests: 2000, window: 3600, local: true },
  paletteSeenDaily: { requests: 100000, window: 86400, site: true, lease: 200 },
  // An error a page reports from the reader's browser, logged.
  clientError: { requests: 20, window: 3600, local: true },
  clientErrorDaily: { requests: 5000, window: 86400, site: true, lease: 10 },
  // The slowest press of a page's visit, which a page reports once as it is hidden.
  slowPress: { requests: 60, window: 3600, local: true },
  slowPressDaily: { requests: 30000, window: 86400, site: true, lease: 30 },
  // A public list or search the edge cache did not hold: each reads the database.
  listMiss: { requests: 60, window: 60, local: true },
  /* Work no cache holds, for the whole site (apps/web/src/server/ceiling.ts): an address's minute in this isolate for
     what is no list, and for the search's suggestions, which a reader typing asks for at each pause; the site's ten
     minutes of pages, and of the lists' and searches' data; past those, an account's ten minutes inside every
     signed-in reader's, and browsers on HTTP/3 and link previews each their own; and what this isolate draws alone
     while the limiter cannot answer, for anyone and again for readers signed in. */
  renderMiss: { requests: 60, window: 60, local: true },
  suggestMiss: { requests: 240, window: 60, local: true },
  pageRender: { requests: 3000, window: 600, site: true, lease: 8 },
  dataMiss: { requests: 1000, window: 600, site: true, lease: 4 },
  renderAccount: { requests: 200, window: 600, lease: 2 },
  renderSignedIn: { requests: 300, window: 600, site: true, lease: 2 },
  renderHttp3: { requests: 500, window: 600, site: true, lease: 4 },
  renderPreview: { requests: 100, window: 600, site: true, lease: 2 },
  renderLocal: { requests: 300, window: 600, local: true, fixed: true },
  // An old link no map holds and the edge cache did not hold, fitted on the Worker: a fit is CPU alone, tens of
  // milliseconds, per address and for the site's day. The day's is sized for the move from the old app: crawlers asked
  // about 150,000 such links a day after it (17 Oct 2026) and spent 50,000 in nine hours, after which an old link
  // answered the page a browser fits, never a 301 a search engine follows. At about 60 ms a fit the whole allowance is
  // about 18M CPU-ms a day, and 90M at the fit's budget.
  oldLinkFit: { requests: 60, window: 60, local: true },
  oldLinkFitDaily: { requests: 300000, window: 86400, site: true, lease: 20 },
  // Like counts a page reads again once its own are old: up to 96 rows each, which no cache keeps.
  likeCounts: { requests: 60, window: 60, local: true },
  // An account's own Saved list and sync, a page load or a window focus each.
  savedRead: { requests: 60, window: 60, local: true },
  // Saved as the server reads it, a page or a search: a search ranks every like the account has, so its day of them is
  // bounded however many it holds.
  savedListDaily: { requests: 3000, window: 86400, lease: 16 }
} as const satisfies Record<string, Limit>;

export type LimitName = keyof typeof LIMITS;

export const STAGING_WORK_SCALE = 100;

export const isLimitName = (value: string): value is LimitName => Object.hasOwn(LIMITS, value);

/** A limit as it is counted: a `work` limit of a `scaled` check allows STAGING_WORK_SCALE times as much. */
export function limitOf(name: LimitName, scaled = false): Limit {
  const limit: Limit = LIMITS[name];
  return scaled && limit.work ? { ...limit, requests: limit.requests * STAGING_WORK_SCALE } : limit;
}
