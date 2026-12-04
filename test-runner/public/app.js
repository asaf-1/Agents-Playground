// Test Runner front end. No framework, no build step, no dependencies — this
// app has to start with a bare `node server.js` from its own folder on any box
// with Node 20, so the browser side stays plain DOM too.
//
// Three rules hold the code together:
//
//   1. Every string that came from the server is written with textContent or
//      set through a validated href. Nothing server-provided ever reaches
//      innerHTML, so a flow name, a username, or a line of console output
//      cannot inject markup. Log text is the sharpest case: it is whatever a
//      test, a fixture, or the site under test decided to print.
//   2. The server is the authority on what is legal. We validate input here to
//      save a round trip and to give fast feedback, then show the server's own
//      message verbatim when it disagrees — those messages are written to be
//      read by a person.
//   3. Work follows the visible tab. A tab loads when it is first opened, and
//      the run poller only ticks while History is on screen: a forgotten
//      background tab must not spend the team's GitHub API quota.

(function () {
  // Strict mode for the whole file.
  "use strict";

  // How often runs refresh, and how many the history shows.
  var POLL_MS = 5000;
  var HISTORY_LIMIT = 50;

  // A tab left open on a finished run should not poll forever, and neither
  // should one whose server keeps returning a run we cannot interpret. Both
  // cases are bounded here rather than trusted to the data.
  var MAX_POLL_CYCLES = 360; // 30 minutes of 5s ticks
  var MAX_POLL_FAILURES = 3;

  // GitHub creates the workflow run a moment after accepting the dispatch, so
  // a fresh run can be missing from the first list. Keep polling for a while
  // even when nothing in the list looks active.
  var AWAIT_RUN_MS = 90 * 1000;

  // Run options are a per-person convenience, not state the server owns, so
  // localStorage is the right home for them. Credentials never go here — the
  // session is an HttpOnly cookie the browser manages and JS cannot read.
  var OPTIONS_KEY = "testRunner.options.v1";

  // The open tab belongs to this browser tab, not to the person: two windows
  // side by side is a normal way to use this, so sessionStorage.
  var TAB_KEY = "testRunner.tab.v1";

  // Light or dark is a display preference, not a credential, and it belongs to
  // the person rather than to one window — so localStorage, and nothing else
  // ever goes in here. Absent means "follow the operating system".
  var THEME_KEY = "testRunner.theme.v1";

  // Three states, cycled in this order by one button. "system" is a real
  // choice, not the absence of one, so it is in the ring rather than only the
  // starting point.
  var THEME_ORDER = { system: "light", light: "dark", dark: "system" };

  // The accessible name for each state: what is on now, and what the next press
  // will do. The markup used to hardcode "Dark theme" in every state, which was
  // wrong in two of the three.
  var THEME_ARIA = {
    system: "Theme: following the system. Press to switch to light.",
    light: "Theme: light. Press to switch to dark.",
    dark: "Theme: dark. Press to follow the system theme.",
  };

  // Held here rather than on `state` because it is applied on the line below,
  // long before that object exists.
  var themeMode = storedTheme();

  // Applied at the top of the file rather than from the startup tail: this runs
  // the moment the deferred bundle is parsed, which is the earliest moment
  // available to us. The conventional pre-paint inline <script> in <head> would
  // be earlier, but server.js sends `script-src 'self'` with no nonce, so an
  // inline script is blocked with no visible error - it would flash the wrong
  // theme and report nothing. A separate /theme-boot.js file would work, but
  // only once it is added to the STATIC_FILES allowlist in server.js.
  applyTheme(themeMode);

  // Mirrors src/auth.js (USERNAME_PATTERN, PASSWORD_MIN). The server is the
  // authority and its refusal is shown verbatim; these exist so the form can
  // state the real rule and catch a violation without a round trip. The sign-up
  // shape is narrower than the store's, which also accepts "@" and shorter
  // names for accounts an operator hand-edited in. Keep in step with auth.js.
  var SIGNUP_USERNAME_PATTERN = /^[A-Za-z0-9._-]{3,32}$/;
  var SIGNUP_PASSWORD_MIN = 10;

  // The workflow declares `shards` and `workers` as `type: choice` inputs with
  // exactly these options, so GitHub rejects any other value and the server
  // snaps a request down to the nearest one. Mirrors DISPATCHABLE_SHARDS and
  // DISPATCHABLE_WORKERS in src/github.js: offering anything else here is a
  // promise this app cannot keep.
  var DISPATCHABLE_COUNTS = [1, 2, 4, 8];

  // How the server records who pressed Run. Every dispatch uses this app's own
  // token, so GitHub attributes all of them to the token owner; github.js puts
  // the real requester in the run's `reason` input as
  // "<user> via test runner" or "<user> via test runner: <free text>".
  // Keep in step with startRun() in src/github.js.
  var ATTRIBUTION_MARKER = " via test runner";

  // The same requester, on the one channel that survives a reload: the runner
  // workflow's `run-name` puts it at the END of the run title, and GitHub
  // returns that title as `display_title` with run metadata - which it never
  // does for dispatch inputs. Keep this marker byte-for-byte in step with
  // run-name; the separator is U+00B7, not an ASCII dot.
  var TITLE_REQUESTER_MARKER = " · requested by ";

  // A token parsed out of a title is only a name if it has an account's shape.
  // Wider than SIGNUP_USERNAME_PATTERN so a GitHub login typed into the Actions
  // form by hand also lands, and still whitespace-free - which is what keeps a
  // sentence of free text out of the "Started by" column.
  var TITLE_REQUESTER_SHAPE = /^[A-Za-z0-9._-]{1,48}$/;

  // That reason only reaches the browser in the dispatch response, so it is
  // remembered per run id for as long as the session lasts. Bounded because it
  // is a cache, not a record: the runs it describes scroll off the 50-run page
  // long before this fills.
  var MAX_ATTRIBUTIONS = 200;

  // USERS is admin-only, and it is filtered out of this list rather than
  // hidden, so a non-admin page contains no such control at all.
  var TABS = [
    { id: "dashboard", label: "Dashboard", icon: "grid", adminOnly: false },
    { id: "run", label: "Run", icon: "play", adminOnly: false },
    { id: "history", label: "History", icon: "list", adminOnly: false },
    { id: "reports", label: "Reports", icon: "gauge", adminOnly: false },
    { id: "triage", label: "Triage", icon: "target", adminOnly: false },
    { id: "users", label: "Users", icon: "users", adminOnly: true },
  ];

  // The three levels of the picker, from the usual runs down to one block of
  // tests. `note` is the sentence under the switch, `one`/`many` the words the
  // counter uses.
  var LEVELS = [
    {
      kind: "group",
      label: "Suites",
      icon: "layers",
      one: "suite",
      many: "suites",
      note: "The usual runs. Each one bundles the pages it checks and is named for what it answers.",
    },
    {
      kind: "spec",
      label: "Pages",
      icon: "file",
      one: "page",
      many: "pages",
      note: "One screen or API area of the site: every check in one spec file.",
    },
    {
      kind: "suite",
      label: "Single checks",
      icon: "target",
      one: "check",
      many: "checks",
      note: "One block of tests inside a page, for a narrow question.",
    },
  ];

  // KINDS is the same list under the names the dashboard's summary uses.
  var KINDS = LEVELS.map(function (level) {
    return { kind: level.kind, label: level.label };
  });

  // An icon and a tone per curated suite, by id. A suite the catalog gains
  // later falls back to the level's own icon, so nothing here can break it.
  var GROUP_ICONS = {
    "group-smoke": { icon: "play", tone: "ok" },
    "group-sanity": { icon: "flask", tone: "cyan" },
    "group-regression": { icon: "refresh", tone: "info" },
    "group-functional": { icon: "check", tone: "ok" },
    "group-api": { icon: "server", tone: "cyan" },
    "group-python-api": { icon: "python", tone: "cyan" },
    "group-e2e": { icon: "layout", tone: "" },
    "group-python-e2e": { icon: "python", tone: "" },
    "group-seeded-defects": { icon: "bug", tone: "warn" },
    "group-visual": { icon: "image", tone: "infra" },
    "group-unit": { icon: "box", tone: "ok" },
    "group-nonfunctional": { icon: "shield", tone: "info" },
    "group-infra": { icon: "grid", tone: "infra" },
    "group-perf-baseline": { icon: "gauge", tone: "info" },
    "group-perf-load": { icon: "users", tone: "info" },
    "group-perf-stress": { icon: "gauge", tone: "warn" },
    "group-perf-spike": { icon: "split", tone: "warn" },
    "group-perf-soak": { icon: "clock", tone: "info" },
    "group-perf-breakpoint": { icon: "alert", tone: "warn" },
    "group-agents": { icon: "cpu", tone: "warn" },
  };

  // The headings the Suites level groups its cards under, in this order: one
  // suite per test type (flow-groups.json gives each its category). A suite
  // with a category not listed here joins "Other".
  var SUITE_CATEGORIES = [
    { key: "functional", label: "Functional", icon: "check" },
    { key: "non-functional", label: "Non-Functional", icon: "shield" },
    { key: "performance", label: "Performance (k6)", icon: "gauge" },
    { key: "agents", label: "AI Agents", icon: "cpu" },
  ];
  var OTHER_CATEGORY = { key: "other", label: "Other", icon: "layers" };

  // The areas pages and single checks are grouped under, in this order. A
  // flow joins the first area whose test matches its catalog name.
  var AREAS = [
    {
      key: "bank-screens",
      label: "Bank screens",
      icon: "bank",
      tone: "",
      test: /^app:react-bank/,
    },
    {
      key: "bank-api",
      label: "Bank API",
      icon: "server",
      tone: "cyan",
      test: /^app:api-bank/,
    },
    {
      key: "faults",
      label: "Planted faults",
      icon: "bug",
      tone: "warn",
      test: /^app:bank-.*-?bugs|^app:(api|react)-practice/,
    },
    {
      key: "react",
      label: "React app",
      icon: "layout",
      tone: "info",
      test: /^app:/,
    },
    {
      key: "classic",
      label: "Classic site",
      icon: "globe",
      tone: "infra",
      test: /^(sanity|functional|contract|nonfunctional|generated|e2e):/,
    },
    {
      key: "agents",
      label: "Agent scenarios",
      icon: "cpu",
      tone: "ok",
      test: /^scenarios:/,
    },
    {
      key: "visual",
      label: "Visual snapshots",
      icon: "image",
      tone: "infra",
      test: /^visual:/,
    },
  ];

  // Flows that fit no area.
  var OTHER_AREA = { key: "other", label: "Other", icon: "file", tone: "" };

  // The first dropdown's Type choices (Asaf, 2026-12-03: "i need filter so i
  // can choose 'back office' or 'e2e'"). Each says what it takes: pages and
  // single checks by their catalog name (as AREAS sorts them) or a tag, suites
  // by id (as GROUP_ICONS names them), and some by the flow's runner. A choice
  // that takes nothing at the open level is not offered.
  var PICK_TYPES = [
    {
      key: "e2e",
      label: "E2E screens",
      page: /^app:react-|^sanity:|^e2e:/,
      suites: ["group-e2e", "group-python-e2e"],
    },
    // From the tests' own @ui-only tag, which discovery copies into the
    // catalog: a new UI-only spec joins by itself.
    { key: "ui-only", label: "UI-only", tag: "ui-only" },
    {
      key: "api",
      label: "API",
      page: /^app:api-|^contract:/,
      suites: ["group-api", "group-python-api"],
    },
    {
      key: "faults",
      label: "Planted faults",
      page: /^app:bank-.*-?bugs|^app:(api|react)-practice/,
      suites: ["group-seeded-defects"],
    },
    { key: "python", label: "Python", runner: "pytest" },
    {
      key: "visual",
      label: "Visual",
      page: /^visual:/,
      runner: "playwright-visual",
    },
    {
      key: "a11y",
      label: "Accessibility",
      page: /a11y|^nonfunctional:/,
      suites: ["group-nonfunctional"],
    },
    {
      key: "smoke",
      label: "Smoke & sanity",
      page: /^canary:|^sanity:/,
      suites: ["group-smoke", "group-sanity"],
    },
    {
      key: "infra",
      label: "Infra",
      page: /^infra:/,
      suites: ["group-infra"],
    },
    {
      key: "agents",
      label: "AI agents",
      page: /^scenarios:/,
      suites: ["group-agents"],
    },
    { key: "k6", label: "Load (k6)", runner: "k6" },
    { key: "unit", label: "Unit", runner: "vitest" },
  ];

  // The first dropdown's Part of the bank choices, for pages and single checks
  // only (a suite runs every part). Each reads the page's name after its
  // folder ("react-bank-backoffice"); a page can sit in more than one part.
  var PICK_TOPICS = [
    {
      key: "backoffice",
      label: "Back office",
      page: /backoffice|back-office|staff|react-users|rbac/,
    },
    {
      key: "accounts",
      label: "Accounts & transfers",
      page: /account|money|transfer|payee|connected/,
    },
    { key: "cards", label: "Cards", page: /card/ },
    { key: "bills", label: "Bills & loans", page: /bill|loan|schedul/ },
    { key: "rules", label: "Rules", page: /rules/ },
    { key: "shop", label: "Shop & orders", page: /shop|order|product/ },
    { key: "markets", label: "Markets & coins", page: /market|trading|wallet/ },
    {
      key: "developer",
      label: "Developer & API keys",
      page: /(^|-)keys?(-|$)|developer|graphql|openapi|schema|client-limits|governance/,
    },
    {
      key: "security",
      label: "Sign-in & security",
      page: /sign-?in|signup|security|session|devices|auth|lost-answer/,
    },
    {
      key: "support",
      label: "Support & messages",
      page: /support|request|notification/,
    },
    {
      key: "profile",
      label: "Profile & settings",
      page: /profile|settings|locale|your-date/,
    },
    { key: "practice", label: "Practice guide", page: /practice/ },
    {
      key: "home",
      label: "Home & menus",
      page: /home|nav-groups|shell|not-found|react-flows/,
    },
  ];

  // Spellings a name-to-words conversion gets wrong on its own.
  var WORD_FIXES = {
    api: "API",
    graphql: "GraphQL",
    a11y: "accessibility",
    rbac: "RBAC",
    csv: "CSV",
    ui: "UI",
    openapi: "OpenAPI",
    tanstack: "TanStack",
    cta: "call to action",
    rhf: "React Hook Form",
    zod: "Zod",
    react: "React",
    e2e: "end to end",
    nonfunctional: "non-functional",
    idor: "IDOR",
    csp: "CSP",
  };

  // How long a run takes before a single test starts: checkout, npm ci and
  // the browser install on a GitHub runner. Measured at about a minute and a
  // quarter; the estimate says "about", and the last real run wins over it.
  var SETUP_SECONDS = 75;
  var SECONDS_PER_TEST = 4;
  // The Report job, which only a sharded run waits on after its shards.
  var REPORT_SECONDS = 45;

  // The run's verdict in words. Keep in step with classifyOutcome in
  // src/github.js, which is where these outcomes come from.
  var OUTCOME_LABELS = {
    passed: "Passed",
    failed: "Failed",
    infra: "Pipeline problem",
    cancelled: "Cancelled",
    running: "Running",
    queued: "Queued",
  };

  // Each outcome's icon.
  var OUTCOME_ICONS = {
    passed: "check",
    failed: "x",
    infra: "alert",
    cancelled: "x",
    running: "clock",
    queued: "clock",
  };

  // SVG's namespace, for drawing charts.
  var SVG_NS = "http://www.w3.org/2000/svg";

  // GitHub's conclusion vocabulary, rendered in words a person reads rather
  // than the API's snake_case.
  var CONCLUSION_LABELS = {
    success: "success",
    failure: "failure",
    cancelled: "cancelled",
    timed_out: "timed out",
    skipped: "skipped",
    startup_failure: "startup failure",
    action_required: "action required",
    neutral: "neutral",
    stale: "stale",
  };

  // Everything the page knows: which screen, who is signed in, the open tab,
  // and each tab's data and state.
  var state = {
    screen: "boot",
    session: null,
    // Bumped every time the signed-in session is torn down. A response that
    // was already in flight then lands with a stale epoch and is dropped -
    // without it, a poll tick or a Refresh that resolved after sign-out wrote
    // the previous person's runs back into state and flipped loaded.history
    // true, so the next sign-in took the "already loaded" path and showed
    // somebody else's history as current.
    epoch: 0,
    authTab: "signin",
    tab: "dashboard",
    loaded: {
      dashboard: false,
      flows: false,
      history: false,
      users: false,
      reports: false,
    },

    flows: [],
    totals: null,
    source: "",
    dispatch: null,
    environments: null,
    flowsError: "",
    filter: "",
    // The two dropdowns: "" for all, "type:<key>" or "topic:<key>"; and one
    // heading's key (an area or a suite category).
    pick: "",
    section: "",
    // Which level of the picker is open: group, spec or suite.
    level: "group",
    // The flow waiting in the confirm dialog, and where the click came from.
    confirm: null,
    // The run open on the run page, and what has been loaded about it.
    view: "",
    detail: {}, // run id -> { run, jobs, artifacts }
    // run id -> why its detail could not be read, while nothing about it has
    // loaded: an address for a run that does not exist, or is not this
    // runner's, says so instead of "Loading…" for ever.
    detailError: {},
    results: {}, // run id -> the results payload
    elapsedTimer: null,
    // The Running now line's one-second clock.
    liveTimer: null,
    historySearch: "",
    savedEnvironment: "",
    starting: null, // flow id currently being dispatched
    inFlight: false,

    dashboard: null,

    // The Reports and Triage tabs: one payload, one set of filters.
    report: null,
    reportFilters: { window: "14d", flow: "", actor: "", outcome: "" },
    // Bumped per request, so a slow answer to an older filter choice never
    // overwrites the newer one.
    reportTicket: 0,

    runs: [],
    historyFilter: "",
    logs: {}, // run id -> { open, loading, fetched, error, payload, version }
    cancelling: {}, // run id -> true while its cancel request is in flight
    attribution: {}, // run id -> { requester, note } parsed from the dispatch
    attributionOrder: [], // insertion order, so the map above stays bounded

    users: [],
    signupMode: "",
    inviteCodeSet: false,
    pendingDelete: "", // username awaiting a second click on Delete
    userBusy: "",
    userBusyLabel: "",

    pollTimer: null,
    pollCycles: 0,
    pollFailures: 0,
    // The run page's own count of tries that loaded nothing, apart from the
    // lists' count above, so a wrong run address never stops History's
    // refresh.
    viewFailures: 0,
    awaitingRunSince: 0,
  };

  // History rows are kept and updated rather than rebuilt on every poll: a
  // colleague reading a <pre> of live console output must not lose their scroll
  // position, or their keyboard focus, every five seconds.
  var rows = Object.create(null);

  // ─────────────────────────── DOM plumbing ───────────────────────────

  function pick(testid) {
    return document.querySelector('[data-testid="' + testid + '"]');
  }

  // A new element, with its class and text.
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null && text !== "") {
      node.textContent = String(text);
    }
    return node;
  }

  // Show or hide an element.
  function show(node, visible) {
    if (!node) return;
    if (visible) node.removeAttribute("hidden");
    else node.setAttribute("hidden", "");
  }

  // Set an element's text.
  function setText(node, text) {
    if (node) node.textContent = text === undefined ? "" : String(text);
  }

  // Every element the code touches, found once by its data-testid.
  var dom = {
    boot: pick("boot-screen"),
    bootMessage: pick("boot-message"),
    bootFault: document.getElementById("boot-fault"),
    bootError: pick("boot-error"),
    bootRetry: pick("boot-retry"),

    authScreen: pick("auth-screen"),
    authTabs: pick("auth-tabs"),
    tabSignin: pick("auth-tab-signin"),
    tabSignup: pick("auth-tab-signup"),
    signinForm: pick("signin-form"),
    signinUsername: pick("signin-username"),
    signinPassword: pick("signin-password"),
    signinError: pick("signin-error"),
    signinSubmit: pick("signin-submit"),
    signupForm: pick("signup-form"),
    signupUsername: pick("signup-username"),
    signupPassword: pick("signup-password"),
    signupInvite: pick("signup-invite"),
    signupInviteField: pick("signup-invite-field"),
    signupError: pick("signup-error"),
    signupSubmit: pick("signup-submit"),
    authNote: pick("auth-note"),
    themeToggleAuth: pick("theme-toggle-auth"),
    themeLabelAuth: pick("theme-label-auth"),

    runnerScreen: pick("runner-screen"),
    sessionUsername: pick("session-username"),
    sessionRole: pick("session-role"),
    signout: pick("signout-button"),
    themeToggle: pick("theme-toggle"),
    themeLabel: pick("theme-label"),
    dispatchRepo: pick("dispatch-repo"),
    dispatchRef: pick("dispatch-ref"),
    dispatchWorkflow: pick("dispatch-workflow"),
    flowsSource: pick("flows-source"),
    dispatchBanner: pick("dispatch-banner"),
    dispatchReasons: pick("dispatch-reasons"),
    dispatchStub: pick("dispatch-stub"),

    tabbar: document.getElementById("tabbar"),
    // Running now, under the tabs.
    liveRuns: pick("live-runs"),
    liveRunsList: pick("live-runs-list"),
    panels: {
      dashboard: pick("panel-dashboard"),
      run: pick("panel-run"),
      history: pick("panel-history"),
      users: pick("panel-users"),
      reports: pick("panel-reports"),
      triage: pick("panel-triage"),
      view: pick("panel-run-view"),
    },

    dashboardWindow: pick("dashboard-window"),
    dashboardRefresh: pick("dashboard-refresh"),
    dashboardError: pick("dashboard-error"),
    tileTotal: pick("tile-total"),
    tileTotalNote: pick("tile-total-note"),
    tileSuccess: pick("tile-success"),
    tileSuccessNote: pick("tile-success-note"),
    tileActive: pick("tile-active"),
    tileActiveNote: pick("tile-active-note"),
    tileFlows: pick("tile-flows"),
    tileFlowsNote: pick("tile-flows-note"),
    quickStatus: pick("quick-status"),
    quickRuns: pick("quick-runs"),
    lastRun: pick("last-run"),
    recentRuns: pick("recent-runs"),

    optionsForm: pick("options-form"),
    optionsReset: pick("options-reset"),
    optionsCard: pick("options-card"),
    optionsSummary: pick("options-summary"),
    environment: pick("option-environment"),
    environmentHint: pick("option-environment-hint"),
    targetHint: pick("option-target-hint"),
    targetUrl: pick("option-target-url"),
    browser: pick("option-browser"),
    shards: pick("option-shards"),
    retries: pick("option-retries"),
    workers: pick("option-workers"),
    reason: pick("option-reason"),
    reasonCount: pick("reason-count"),
    flowsRefresh: pick("flows-refresh"),
    flowFilter: pick("flow-filter"),
    flowPick: pick("flow-pick"),
    // Not "flow-section": that names each heading's section in the list.
    flowSection: pick("flow-pick-section"),
    flowCount: pick("flow-count"),
    flowsError: pick("flows-error"),
    flowList: pick("flow-list"),
    pickerLevels: pick("picker-levels"),
    pickerLevelNote: pick("picker-level-note"),
    runStatus: pick("run-status"),

    historyPolling: pick("history-polling"),
    historyCount: pick("history-count"),
    historyRefresh: pick("history-refresh"),
    historyFilter: pick("history-filter"),
    historySearch: pick("history-search"),
    historyStatus: pick("history-status"),
    historyBody: pick("history-body"),
    historyEmpty: pick("history-empty"),

    runViewBack: pick("run-view-back"),
    runViewTitle: pick("run-view-title"),
    runViewSubtitle: pick("run-view-subtitle"),
    runViewOutcome: pick("run-view-outcome"),
    runViewCancel: pick("run-view-cancel"),
    runViewRerun: pick("run-view-rerun"),
    runViewOpen: pick("run-view-open"),
    runViewStatus: pick("run-view-status"),
    runViewSteps: pick("run-view-steps"),
    runViewFacts: pick("run-view-facts"),
    runViewResults: pick("run-view-results"),
    runViewArtifacts: pick("run-view-artifacts"),
    runViewLogs: pick("run-view-logs"),

    confirm: document.getElementById("run-confirm"),
    confirmTitle: pick("run-confirm-title"),
    confirmWhat: pick("run-confirm-what"),
    confirmFacts: pick("run-confirm-facts"),
    confirmReason: pick("run-confirm-reason"),
    confirmNote: pick("run-confirm-note"),
    confirmStart: pick("run-confirm-start"),
    confirmCancel: pick("run-confirm-cancel"),

    usersCount: pick("users-count"),
    usersRefresh: pick("users-refresh"),
    usersSignupMode: pick("users-signup-mode"),
    usersInviteCode: pick("users-invite-code"),
    configDetailCard: pick("config-detail-card"),
    configDetailList: pick("config-detail-list"),
    usersError: pick("users-error"),
    usersStatus: pick("users-status"),
    usersBody: pick("users-body"),
    usersEmpty: pick("users-empty"),

    skipLink: pick("skip-link"),
    footerSession: pick("footer-session"),
  };

  // ───────────────────────────── transport ─────────────────────────────

  function apiError(message, status) {
    var error = new Error(message);
    error.status = status || 0;
    return error;
  }

  // Call the runner's API: JSON in and out, the session cookie sent, never
  // cached; a failed status or no connection becomes an error with a plain
  // message.
  function api(path, options) {
    var settings = options || {};
    var init = {
      method: settings.method || "GET",
      // The session cookie is the only credential; nothing is ever attached
      // by hand, and no token exists on this side to leak.
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
    };

    // A body goes as JSON.
    if (settings.body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(settings.body);
    }

    // Read the answer as text, then as JSON when it parses.
    return fetch(path, init).then(
      function (response) {
        // Read as text first: an error page, a proxy timeout, or an empty 204
        // are all things JSON.parse would throw on, and a parse crash would
        // hide the status code that actually explains the failure.
        return response.text().then(function (raw) {
          var payload = null;

          if (raw) {
            try {
              payload = JSON.parse(raw);
            } catch (error) {
              payload = null;
            }
          }

          // A failed status: the server's message, or the status.
          if (!response.ok) {
            var message =
              payload && typeof payload.message === "string" && payload.message
                ? payload.message
                : "The server returned HTTP " + response.status + ".";
            throw apiError(message, response.status);
          }

          return payload || {};
        });
      },
      function () {
        throw apiError(
          "Cannot reach the runner server. Check your connection, then retry.",
          0,
        );
      },
    );
  }

  // A 401 anywhere means the session went away underneath us: it expired, the
  // server restarted (sessions are in memory), or an admin deleted the account.
  // Drop to the auth screen once, centrally, instead of leaving dead panels on
  // screen.
  function isSessionLoss(error) {
    return error && error.status === 401 && state.screen === "runner";
  }

  // Is a response that started in epoch `epoch` still worth acting on?
  //
  // Every loader captures state.epoch before it fetches and checks this before
  // it writes anything back. Requests are not cancelled when somebody signs
  // out - fetch is already on the wire - so the discipline has to be at the
  // landing end: no handler may touch state or the DOM once the session it
  // belongs to is gone, or the runner screen has been left behind.
  function stale(epoch) {
    return state.screen !== "runner" || epoch !== state.epoch;
  }

  // The session ended: clear everything and go back to sign-in, saying why.
  function handleSessionLoss() {
    resetRunnerState();
    state.session = null;
    renderAuth();
    showScreen("auth");
    setText(
      dom.authNote,
      "Your session ended. Sign in again to start test runs.",
    );
    if (dom.signinUsername) dom.signinUsername.focus();
  }

  // Everything a signed-in person could see is dropped here: run history,
  // usernames, cached log text. Signing out must not leave the next person at
  // this keyboard a rendered copy of it.
  function resetRunnerState() {
    // Stop refreshing.
    stopPolling();

    // First, and before any awaited work: from here on every response still in
    // flight belongs to a session that no longer exists.
    state.epoch += 1;

    // Forget every tab's data and state.
    state.flows = [];
    state.totals = null;
    state.source = "";
    state.environments = null;
    state.flowsError = "";
    state.filter = "";
    state.pick = "";
    state.section = "";
    state.starting = null;
    state.dashboard = null;
    state.runs = [];
    state.historyFilter = "";
    state.historySearch = "";
    state.confirm = null;
    state.view = "";
    state.detail = {};
    state.detailError = {};
    state.results = {};
    stopElapsedClock();
    if (dom.confirm && dom.confirm.open) dom.confirm.close();
    state.logs = {};
    state.cancelling = {};
    state.attribution = {};
    state.attributionOrder = [];
    state.users = [];
    state.signupMode = "";
    state.inviteCodeSet = false;
    state.pendingDelete = "";
    state.userBusy = "";
    state.userBusyLabel = "";
    state.awaitingRunSince = 0;
    state.loaded = {
      dashboard: false,
      flows: false,
      history: false,
      users: false,
      reports: false,
    };
    state.report = null;
    state.reportFilters = { window: "14d", flow: "", actor: "", outcome: "" };

    // Forget the flow rows built so far.
    rows = Object.create(null);

    // Empty the lists and filters on the page.
    if (dom.flowList) dom.flowList.replaceChildren();
    if (dom.historyBody) dom.historyBody.replaceChildren();
    if (dom.usersBody) dom.usersBody.replaceChildren();
    if (dom.recentRuns) dom.recentRuns.replaceChildren();
    if (dom.quickRuns) dom.quickRuns.replaceChildren();
    if (dom.flowFilter) dom.flowFilter.value = "";
    if (dom.flowPick) {
      dom.flowPick.replaceChildren();
      dom.flowPick.dataset.signature = "";
    }
    if (dom.flowSection) {
      dom.flowSection.replaceChildren();
      dom.flowSection.dataset.signature = "";
    }
    if (dom.historyFilter) dom.historyFilter.value = "";
    if (dom.historySearch) dom.historySearch.value = "";
    if (dom.runViewLogs) dom.runViewLogs.replaceChildren();

    // The previous person's live runs must not stay on the line either.
    renderLiveRuns();

    // Clear the status lines and errors.
    setStatus(dom.runStatus, "");
    setStatus(dom.quickStatus, "");
    setStatus(dom.historyStatus, "");
    setStatus(dom.usersStatus, "");
    setStatus(dom.runViewStatus, "");
    setText(dom.dashboardError, "");
    setText(dom.usersError, "");
    setFlowsError("");

    // The previous person's report must not flash up for the next one while
    // their own loads.
    [reportDom.reports, reportDom.triage].forEach(function (panel) {
      // Blank each Reports and Triage element: a tile back to —, text emptied,
      // a list or chart emptied.
      Object.keys(panel).forEach(function (key) {
        var node = panel[key];
        if (!node || key === "filters" || key === "refresh") return;
        if (node.tagName === "A") return;
        if (node.classList.contains("tile-val")) node.textContent = "—";
        else if (node.tagName === "P" || node.tagName === "SPAN") {
          node.textContent = "";
        } else node.replaceChildren();
      });
    });
  }

  // ────────────────────────────── screens ──────────────────────────────

  function showScreen(name) {
    // Show that screen and hide the others.
    state.screen = name;
    show(dom.boot, name === "boot");
    show(dom.authScreen, name === "auth");
    show(dom.runnerScreen, name === "runner");

    // The skip link has to land inside the screen that is actually visible.
    if (dom.skipLink) {
      dom.skipLink.href = name === "runner" ? "#runner-main" : "#auth-main";
    }

    // Polling is a side effect of being on the runner screen, on the History
    // tab, with an active run. Re-evaluating here is what guarantees we never
    // poll a screen nobody is looking at.
    schedulePolling();
  }

  // ─────────────────────────────── auth UI ───────────────────────────────

  function signupAllowed() {
    // Is sign-up offered: open or invite mode, and a store that can take it.
    var session = state.session || {};
    var mode = session.signupMode;

    // signupAvailable is the server's own answer to "would a signup work right
    // now". The mode alone is not enough: on a host with no writable disk the
    // mode still reads "invite" while every signup is refused, so the form used
    // to invite somebody to choose a password and then fail them. Only an
    // explicit false hides it, so a server that does not send the field behaves
    // exactly as before.
    if (session.signupAvailable === false) return false;

    return mode === "open" || mode === "invite";
  }

  // The sign-in screen: which tab, whether sign-up and the invite field show,
  // and the line under the form.
  function renderAuth() {
    var session = state.session || {};
    var mode = session.signupMode || "";
    var accounts = Number(session.accounts);
    var canSignUp = signupAllowed();

    // With signup off there is only one thing to do here, so the toggle is
    // noise. Hide it and make sure we are not left on a hidden form.
    show(dom.authTabs, canSignUp);
    if (!canSignUp && state.authTab === "signup") state.authTab = "signin";

    // Show the form for the tab.
    var onSignin = state.authTab === "signin";
    show(dom.signinForm, onSignin);
    show(dom.signupForm, !onSignin && canSignUp);
    show(dom.signupInviteField, mode === "invite");

    // Mark the active tab.
    if (dom.tabSignin) {
      dom.tabSignin.classList.toggle("is-active", onSignin);
      dom.tabSignin.setAttribute("aria-pressed", onSignin ? "true" : "false");
    }
    if (dom.tabSignup) {
      dom.tabSignup.classList.toggle("is-active", !onSignin);
      dom.tabSignup.setAttribute("aria-pressed", onSignin ? "false" : "true");
    }
    if (dom.signupInvite) {
      dom.signupInvite.required = mode === "invite";
    }

    // The server's own reason comes first when there is one. It is the only
    // branch here that explains why a form the visitor may have been told to
    // expect is missing, and saying nothing would leave them retrying.
    var signupNote = firstString(session.signupNote);

    // The line under the form: a sign-up problem, how accounts are issued, or
    // that the first account becomes the admin.
    if (signupNote) {
      setText(dom.authNote, signupNote);
    } else if (mode === "off") {
      setText(
        dom.authNote,
        "Accounts on this instance are issued by an administrator. Ask them " +
          "for one if you do not have credentials yet.",
      );
    } else if (accounts === 0) {
      setText(
        dom.authNote,
        "No accounts exist yet. The first account created becomes the " +
          "administrator.",
      );
    } else {
      setText(dom.authNote, "");
    }
  }

  // Switch between Sign in and Sign up, clearing the errors.
  function setAuthTab(tab) {
    state.authTab = tab;
    setText(dom.signinError, "");
    setText(dom.signupError, "");
    renderAuth();

    var first = tab === "signin" ? dom.signinUsername : dom.signupUsername;
    if (first) first.focus();
  }

  // Lock a button and show its busy label, or unlock it and put its label back.
  function submitting(button, busy, busyLabel) {
    if (!button) return;

    if (busy) {
      if (!button.dataset.idleLabel) {
        // Trimmed because the markup indents button text across lines.
        button.dataset.idleLabel = button.textContent.trim();
      }
      button.disabled = true;
      button.textContent = busyLabel || button.dataset.idleLabel;
      return;
    }

    button.disabled = false;
    if (button.dataset.idleLabel) button.textContent = button.dataset.idleLabel;
  }

  // Sign in: check both fields are filled, then ask the server; on success,
  // open the runner.
  function onSignin(event) {
    event.preventDefault();
    if (state.inFlight) return;

    var username = dom.signinUsername.value.trim();
    var password = dom.signinPassword.value;

    setText(dom.signinError, "");

    if (!username || !password) {
      setText(dom.signinError, "Enter your username and password.");
      return;
    }

    // Lock the form while it is sent.
    state.inFlight = true;
    submitting(dom.signinSubmit, true, "Signing in…");

    // Sign in, then open the runner; a refusal goes under the form.
    api("/api/login", {
      method: "POST",
      body: { username: username, password: password },
    })
      .then(function () {
        dom.signinPassword.value = "";
        return enterRunner();
      })
      .catch(function (error) {
        setText(dom.signinError, error.message);
        dom.signinPassword.select();
      })
      .then(function () {
        state.inFlight = false;
        submitting(dom.signinSubmit, false);
      });
  }

  // Sign up: the same checks the server makes, then ask it; on success, open
  // the runner.
  function onSignup(event) {
    event.preventDefault();
    if (state.inFlight) return;

    // The fields, and whether an invite code is needed.
    var username = dom.signupUsername.value.trim();
    var password = dom.signupPassword.value;
    var inviteCode = dom.signupInvite.value.trim();
    var needsInvite =
      state.session && state.session.signupMode === "invite" ? true : false;

    setText(dom.signupError, "");

    // Both fields, a valid name, a long enough password, and the code when one
    // is needed.
    if (!username || !password) {
      setText(dom.signupError, "Choose a username and a password.");
      return;
    }
    // Both checks state the server's own rule. They used to promise a shorter
    // password and a wider username than auth.js accepts, which turned a
    // correctly filled form into a refusal from the far end.
    if (!SIGNUP_USERNAME_PATTERN.test(username)) {
      setText(
        dom.signupError,
        "Username must be 3-32 characters, using letters, digits, dot, " +
          "underscore or hyphen.",
      );
      return;
    }
    if (password.length < SIGNUP_PASSWORD_MIN) {
      setText(
        dom.signupError,
        "Use a password of at least " + SIGNUP_PASSWORD_MIN + " characters.",
      );
      return;
    }
    if (needsInvite && !inviteCode) {
      setText(dom.signupError, "This instance requires an invite code.");
      return;
    }

    // Lock the form while it is sent.
    state.inFlight = true;
    submitting(dom.signupSubmit, true, "Creating…");

    // Create the account, then open the runner.
    api("/api/signup", {
      method: "POST",
      body: {
        username: username,
        password: password,
        inviteCode: inviteCode,
      },
    })
      .then(function () {
        dom.signupPassword.value = "";
        dom.signupInvite.value = "";
        return enterRunner();
      })
      .catch(function (error) {
        setText(dom.signupError, error.message);
      })
      .then(function () {
        state.inFlight = false;
        submitting(dom.signupSubmit, false);
      });
  }

  // Sign out: stop refreshing, tell the server, clear everything, and go back
  // to sign-in.
  function onSignout() {
    submitting(dom.signout, true, "Signing out…");
    // Before the request, not after it: a poll that fires mid-logout would come
    // back 401 and report an expired session to somebody who chose to leave.
    stopPolling();

    // Even if the call fails, the page signs out.
    api("/api/logout", { method: "POST" })
      .catch(function () {
        // A failed logout still means this tab should stop showing the panel.
        // The cookie either died with the request or is about to.
      })
      .then(function () {
        submitting(dom.signout, false);
        resetRunnerState();
        // The next person starts on the Dashboard, not on this one's screen.
        clearAddress();
        return loadSession();
      })
      .then(function () {
        renderAuth();
        showScreen("auth");
        setText(dom.authNote, "Signed out.");
        if (dom.signinUsername) dom.signinUsername.focus();
      })
      .catch(function (error) {
        showScreen("auth");
        setText(dom.authNote, error.message);
      });
  }

  // ──────────────────────────────── tabs ────────────────────────────────

  function isAdmin() {
    return Boolean(state.session && state.session.role === "admin");
  }

  // The tabs this user may see.
  function visibleTabs() {
    var admin = isAdmin();

    return TABS.filter(function (tab) {
      return !tab.adminOnly || admin;
    });
  }

  // The tab last open in this browser tab, if storage allows.
  function storedTab() {
    try {
      return window.sessionStorage.getItem(TAB_KEY) || "";
    } catch (error) {
      return ""; // private mode, or storage disabled
    }
  }

  // Remember the open tab.
  function rememberTab(id) {
    try {
      window.sessionStorage.setItem(TAB_KEY, id);
    } catch (error) {
      // Losing your place across a refresh is not worth a message, and there
      // is nothing to fall back to.
    }
  }

  // ────────────────────────────── addresses ──────────────────────────────
  //
  // Every screen and every run has its own address after a "#": #/dashboard,
  // #/run, #/history, #/reports, #/triage, #/users and #/runs/<run id>. A
  // refresh, a new tab, a pasted link, or the browser's Back and Forward then
  // land on that screen. Before this the page wrote no address at all, so
  // leaving a run's page in any of those ways lost it (Asaf, 2026-11-26,
  // leaving a soak run). A "#" needs nothing from the server, which serves
  // "/" and its own files only. Only "#/…" is an address: the skip link's
  // "#runner-main" is not one and must not move anybody.

  // A run's address: digits only, as GitHub numbers runs. The server still
  // checks the run is this runner's own before it says anything about it.
  var RUN_ADDRESS = /^#\/runs\/(\d{1,20})$/;
  // A tab's address: a word, checked against the tab list.
  var TAB_ADDRESS = /^#\/([a-z]+)$/;

  // What the address bar names: { run: id }, { tab: id }, or null.
  function addressRoute() {
    var hash = window.location.hash || "";

    var run = RUN_ADDRESS.exec(hash);
    if (run) return { run: run[1] };

    var tab = TAB_ADDRESS.exec(hash);
    var known =
      tab &&
      TABS.some(function (entry) {
        return entry.id === tab[1];
      });

    return known ? { tab: tab[1] } : null;
  }

  // Is what follows the "#" meant as an address at all?
  function hashIsAddress() {
    return (window.location.hash || "").indexOf("#/") === 0;
  }

  // The address of a screen or a run.
  function addressOf(route) {
    return route.run ? "#/runs/" + route.run : "#/" + route.tab;
  }

  // Put a screen's address in the address bar: as a new step for Back and
  // Forward, or in place of the current one (on arrival, and when the address
  // asked for a tab this person does not have).
  function writeAddress(route, replace) {
    var hash = addressOf(route);
    if (window.location.hash === hash) return;

    var url = window.location.pathname + window.location.search + hash;

    try {
      if (replace) window.history.replaceState(null, "", url);
      else window.history.pushState(null, "", url);
    } catch (error) {
      // A browser that refuses history changes still shows the screen; only
      // the address is missing, and there is nothing better to do.
    }
  }

  // Sign out drops the address, so the next person at this keyboard starts on
  // the Dashboard, not on the last screen of the one before.
  function clearAddress() {
    try {
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
    } catch (error) {
      // As above: nothing better to do.
    }
  }

  // Open what an address names; anything else opens `fallback`.
  function openAddress(route, fallback) {
    if (route && route.run) {
      openRunView(route.run, { fromAddress: true });
      return;
    }

    setTab((route && route.tab) || fallback || "dashboard", {
      fromAddress: true,
    });
  }

  // Back, Forward, a typed address or an Open link on the Running now line:
  // show what the address names, unless it is already on screen. Not signed
  // in: nothing here, because signing in reads the address itself.
  function onAddressChange() {
    if (state.screen !== "runner") return;
    if (!hashIsAddress()) return;

    var route = addressRoute();

    // Already showing it: Chrome fires both popstate and hashchange for a
    // typed address, and the second must change nothing.
    if (route && route.run && state.tab === "view" && state.view === route.run)
      return;
    if (route && route.tab && state.tab === route.tab) return;

    // A "Run …?" question left open must not float over the next screen, still
    // armed to start the flow it was asked about.
    if (dom.confirm && dom.confirm.open) dom.confirm.close();

    // An address that names nothing ("#/nothing") opens the Dashboard.
    openAddress(route, "dashboard");
  }

  // ──────────────────────────────── theme ────────────────────────────────

  // Only "light" and "dark" mean anything in storage. Anything else - a value
  // from an older build, a hand-edited one, a browser that throws on access -
  // degrades to following the OS, which is the one state that is always right.
  function storedTheme() {
    // The saved theme, or the system's when none is saved or storage is
    // blocked.
    var value = "";

    try {
      value = window.localStorage.getItem(THEME_KEY) || "";
    } catch (error) {
      return "system"; // private mode, or site data blocked for this origin
    }

    return value === "light" || value === "dark" ? value : "system";
  }

  // Save the theme, if storage allows.
  function rememberTheme(mode) {
    try {
      // "system" is written out rather than the key being deleted, so choosing
      // to follow the OS is distinguishable from never having chosen. Both read
      // back as "system", so nothing downstream has to care.
      window.localStorage.setItem(THEME_KEY, mode);
    } catch (error) {
      // A preference that does not survive a refresh is not worth a message,
      // and there is nothing to fall back to.
    }
  }

  // The entire CSS contract is one attribute on <html>, and the third state is
  // its absence: styles.css maps the dark palette on bare :root and re-maps to
  // light inside `@media (prefers-color-scheme: light) :root:not([data-theme=
  // "dark"])`, so with no attribute the page follows the OS - including a live
  // OS flip - with no JS involved and no matchMedia listener to keep alive.
  //
  // Explicit dark works only by disqualifying that :not() guard; there is no
  // :root[data-theme="dark"] rule for it to match. Tidying the guard out of the
  // stylesheet, or adding a :root:not([data-theme]) rule, breaks a state.
  function applyTheme(mode) {
    var root = document.documentElement;

    if (mode === "light" || mode === "dark") {
      root.setAttribute("data-theme", mode);
    } else {
      root.removeAttribute("data-theme");
    }
  }

  // Two copies of one control - the header's and the sign-in card's - both
  // static markup that showScreen only hides. Painting in place rather than
  // rebuilding keeps focus on the button that was just pressed, and writing
  // both every time is what keeps them in step with no re-wiring.
  function paintTheme(mode) {
    [
      { button: dom.themeToggle, label: dom.themeLabel },
      { button: dom.themeToggleAuth, label: dom.themeLabelAuth },
    ].forEach(function (pair) {
      if (!pair.button || !pair.label) return;

      // Lowercase on purpose: .theme-toggle uppercases it in CSS, and the
      // source voice in these files is lowercase.
      pair.label.textContent = mode;
      pair.button.setAttribute(
        "aria-label",
        THEME_ARIA[mode] || THEME_ARIA.system,
      );
    });
  }

  // The next theme (system, light, dark, round again): apply it, save it, and
  // relabel the buttons.
  function cycleTheme() {
    themeMode = THEME_ORDER[themeMode] || "light";

    // Apply, persist, then paint - so what is on screen always describes what
    // was actually applied.
    applyTheme(themeMode);
    rememberTheme(themeMode);
    paintTheme(themeMode);
  }

  // Build the tab bar: one button per tab this user may see, with its icon,
  // label and count.
  function renderTabs() {
    if (!dom.tabbar) return;

    var fragment = document.createDocumentFragment();

    // Each tab's button.
    visibleTabs().forEach(function (tab) {
      var button = el("button", "tab");
      button.type = "button";
      button.id = "tab-" + tab.id;
      button.setAttribute("role", "tab");
      button.setAttribute("aria-controls", "panel-" + tab.id);
      button.dataset.tab = tab.id;
      button.dataset.testid = "tab-" + tab.id;
      button.appendChild(svgIcon(tab.icon));
      button.appendChild(el("span", "tab-label", tab.label));

      // Its count badge (the History tab shows the runs still going).
      var count = el("span", "tab-count");
      count.dataset.testid = "tab-count-" + tab.id;
      button.appendChild(count);

      fragment.appendChild(button);
    });

    // Put them in, and mark the open one.
    dom.tabbar.replaceChildren(fragment);
    paintTabs();
  }

  // Mark the open tab, and let only it take the Tab key.
  function paintTabs() {
    if (!dom.tabbar) return;

    dom.tabbar.querySelectorAll(".tab").forEach(function (button) {
      var active = button.dataset.tab === state.tab;

      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
      // Roving tabindex: the strip is one tab stop, arrows move within it.
      button.tabIndex = active ? 0 : -1;
    });
  }

  // Open a tab (one this user may see, or the dashboard), show its panel, and
  // load what it needs.
  function setTab(id, options) {
    var allowed = visibleTabs().some(function (tab) {
      return tab.id === id;
    });
    var next = allowed ? id : "dashboard";

    // Remember it, and close any open run page.
    state.tab = next;
    rememberTab(next);

    // Its address: a new step for Back when somebody chose it, in place when
    // it came from the address (where it only changes if the address asked
    // for a tab this person does not have, which fell back to the Dashboard).
    writeAddress({ tab: next }, Boolean(options && options.fromAddress));

    // A half-confirmed delete must not still be armed when the tab comes back.
    if (next !== "users") state.pendingDelete = "";

    // Leaving the run page: it is not a tab, so any tab press closes it.
    state.view = "";
    stopElapsedClock();

    // Show its panel only.
    Object.keys(dom.panels).forEach(function (key) {
      show(dom.panels[key], key === next);
    });

    // Mark it, update the counts, adjust the refresh, and load its data.
    paintTabs();
    updateTabCounts();
    schedulePolling();
    ensureTabData(next, options);
  }

  // A click on a tab opens it.
  function onTabbarClick(event) {
    var button = event.target.closest(".tab");
    if (!button) return;

    setTab(button.dataset.tab);
  }

  // Manual activation: arrows move focus, Enter or Space opens the tab. The
  // panels fetch when they open, so activating one on every arrow press would
  // fire requests nobody asked for.
  function onTabbarKeydown(event) {
    // Arrow keys, Home and End move between the tabs.
    var keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (keys.indexOf(event.key) === -1) return;

    var buttons = Array.prototype.slice.call(
      dom.tabbar.querySelectorAll(".tab"),
    );
    if (!buttons.length) return;

    var current = buttons.indexOf(event.target);
    if (current === -1) return;

    // Where to go, wrapping round at the ends.
    var next = current;
    if (event.key === "ArrowLeft") next = current - 1;
    if (event.key === "ArrowRight") next = current + 1;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = buttons.length - 1;

    if (next < 0) next = buttons.length - 1;
    if (next >= buttons.length) next = 0;

    // Move the keyboard focus there.
    event.preventDefault();
    buttons.forEach(function (button, index) {
      button.tabIndex = index === next ? 0 : -1;
    });
    buttons[next].focus();
  }

  // Load what a tab needs, once, or again when forced.
  function ensureTabData(tab, options) {
    var force = Boolean(options && options.force);

    // Dashboard: its stats, and the flows.
    if (tab === "dashboard") {
      if (force || !state.loaded.dashboard) loadDashboard({ quiet: !force });
      // The quick-run buttons name real flows, so the catalog is needed here
      // as well as on the Run tab.
      if (force || !state.loaded.flows) loadFlows({ quiet: true });
      return;
    }

    // Run: the flows, and the history for the recent runs.
    if (tab === "run") {
      if (force || !state.loaded.flows) loadFlows({ quiet: false });
      // The picker shows how each flow went last time, which lives in the
      // run list; fetched quietly so a slow history never blocks the catalog.
      // The same read feeds the Running now line.
      refreshLiveRuns();
      return;
    }

    // History: the runs.
    if (tab === "history") {
      if (force || !state.loaded.history) {
        loadRuns({ quiet: false }).then(function () {
          schedulePolling();
        });
      }
      return;
    }

    // Users: the accounts, and the runs for the Running now line.
    if (tab === "users") {
      if (force || !state.loaded.users) loadUsers({ quiet: false });
      refreshLiveRuns();
      return;
    }

    // Reports and Triage: the report, and the flows for its filter.
    if (tab === "reports" || tab === "triage") {
      if (force || !state.loaded.reports) loadReport({ quiet: !force });
      else renderReportViews();
      // Flow names in the menus and charts come from the catalog.
      if (!state.loaded.flows) {
        loadFlows({ quiet: true }).then(function () {
          if (state.report) renderReportViews();
        });
      }
      // And the runs for the Running now line.
      refreshLiveRuns();
    }
  }

  // Run, Reports, Triage and Users show no runs of their own, so the Running
  // now line needs the run list read for it: once if it never was, and again
  // on arrival while the line names a run, which may have ended since. On no
  // run at all after the first read, nothing is fetched.
  function refreshLiveRuns() {
    if (state.loaded.history && !liveRuns().length) return;

    // The first read is a normal one: the Run tab's picker takes each flow's
    // last run from it. After that, in the background.
    loadRuns({ quiet: true, background: state.loaded.history }).then(
      function () {
        schedulePolling();
      },
    );
  }

  // The History tab's badge: how many runs are still going. Everything that
  // changes what is known about runs ends here, so the Running now line is
  // redrawn from here too.
  function updateTabCounts() {
    renderLiveRuns();

    if (!dom.tabbar) return;

    var badge = dom.tabbar.querySelector('[data-testid="tab-count-history"]');
    if (!badge) return;

    var active = activeRunCount();
    setText(badge, active > 0 ? String(active) : "");
    badge.title = active > 0 ? active + " run(s) still going" : "";
  }

  // How many runs are going: from the history once it is loaded, otherwise from
  // the dashboard's stats.
  function activeRunCount() {
    // The History list is authoritative once it has been loaded.
    if (state.loaded.history) {
      return state.runs.filter(isActiveRun).length;
    }

    var stats = state.dashboard ? state.dashboard.stats : null;
    // A stats payload with an error in it is a diagnosis, not a count: its
    // zeros describe GitHub being unreachable, not an idle runner.
    var active =
      stats && !firstString(stats.error) ? Number(stats.active) : NaN;

    if (Number.isFinite(active) && active > 0) return active;

    // Neither list is loaded, so the only run we know about is one this tab
    // just started. Counting it is what puts the badge on History immediately.
    return state.runs.filter(isActiveRun).length;
  }

  // ───────────────────────────── running now ─────────────────────────────
  //
  // The line under the tabs: every run still going, on every screen but a
  // run's own page, each with a link to that page. Leaving a run used to lose
  // it, with History > View the only way back (Asaf, 2026-11-26, a soak run).
  // It reads what each screen already refreshes, so it adds no request on
  // History or the Dashboard.

  // At most this many rows; the rest are "+N more in History".
  var LIVE_ROWS_MAX = 3;

  // The runs still going. On the Dashboard from its recent runs, which it
  // refreshes itself; everywhere else from the run list, which those screens
  // refresh for this line.
  function liveRuns() {
    var stats = state.dashboard ? state.dashboard.stats : null;
    var recent = stats && Array.isArray(stats.recent) ? stats.recent : null;
    var pool = state.tab === "dashboard" && recent ? recent : state.runs;

    return pool.filter(isActiveRun);
  }

  // How many are going in all: the Dashboard counts more than its five recent
  // rows can show.
  function liveRunTotal(live) {
    var stats = state.dashboard ? state.dashboard.stats : null;
    var active =
      state.tab === "dashboard" && stats && !firstString(stats.error)
        ? Number(stats.active)
        : NaN;

    return Number.isFinite(active) && active > live.length
      ? active
      : live.length;
  }

  // Which runs are going and how far each got, as one string: it changes only
  // when a run starts, moves from queued to running, or ends.
  function liveSignature(runs) {
    return runs
      .filter(isActiveRun)
      .map(function (run) {
        return runIdOf(run) + ":" + outcomeOf(run);
      })
      .sort()
      .join(",");
  }

  // "Running 2m 05s", "Queued 12s".
  function liveTimeText(run) {
    return outcomeLabel(run) + " " + durationText(run);
  }

  // One run on the line: its light, name, time, who started it, and Open.
  function liveRunRow(run) {
    var id = runIdOf(run);
    var name = runDisplayName(run);

    var item = el("li", "live-run");
    item.dataset.testid = "live-run";
    item.dataset.runId = id;

    // The accent, pulsing, while it runs; grey while it waits for a machine.
    var led = el(
      "span",
      outcomeOf(run) === "queued" ? "led is-wait" : "led led-live",
    );
    led.setAttribute("aria-hidden", "true");
    item.appendChild(led);

    // Its name, and how long it has been going (ticked by paintLiveTimes).
    var title = el("span", "live-run-name", name);
    title.dataset.testid = "live-run-name";
    item.appendChild(title);

    var time = el("span", "live-run-time", liveTimeText(run));
    time.dataset.testid = "live-run-time";
    time.dataset.liveTime = id;
    item.appendChild(time);

    // Who started it, when the run says.
    var requester = runRequesterOf(run);
    if (requester) {
      var who = el("span", "live-run-who", "by " + requester);
      who.dataset.testid = "live-run-who";
      item.appendChild(who);
    }

    // A real link to the run's address: it opens the page here, and a
    // middle-click or "Copy link" works like any other link.
    var open = el("a", "btn btn-tiny", "Open");
    open.href = "#/runs/" + encodeURIComponent(id);
    open.dataset.testid = "live-run-open";
    open.setAttribute(
      "aria-label",
      "Open " + name + ", run " + (runNumberOf(run) || id),
    );
    item.appendChild(open);

    return item;
  }

  // Draw the line: shown with its rows while a run is going, hidden on a
  // run's own page and when nothing is going. The rows are rebuilt only when
  // the runs on it change, so a focused Open link keeps the focus through a
  // refresh; the times tick on their own.
  function renderLiveRuns() {
    if (!dom.liveRuns || !dom.liveRunsList) return;

    var live =
      state.screen === "runner" && state.tab !== "view" ? liveRuns() : [];

    // Nothing going, or a run's own page: no line.
    if (!live.length) {
      show(dom.liveRuns, false);
      dom.liveRunsList.replaceChildren();
      dom.liveRunsList.dataset.key = "";
      stopLiveClock();
      return;
    }

    // The first few, and how many more. The names are in the key because they
    // come from the catalog, which can arrive after the runs: a row drawn
    // before it reads "group-smoke", and must be drawn again as "Smoke Test".
    var shown = live.slice(0, LIVE_ROWS_MAX);
    var more = liveRunTotal(live) - shown.length;
    var key =
      liveSignature(shown) +
      "|" +
      shown.map(runDisplayName).join(",") +
      "|" +
      more;

    // Rebuild only when that changed.
    if (dom.liveRunsList.dataset.key !== key) {
      var fragment = document.createDocumentFragment();

      shown.forEach(function (run) {
        fragment.appendChild(liveRunRow(run));
      });

      // The rest are one link to History.
      if (more > 0) {
        var item = el("li", "live-run");
        var link = el("a", "btn btn-tiny", "+" + more + " more in History");
        link.href = "#/history";
        link.dataset.testid = "live-runs-more";
        item.appendChild(link);
        fragment.appendChild(item);
      }

      dom.liveRunsList.replaceChildren(fragment);
      dom.liveRunsList.dataset.key = key;
    }

    // Show it, with the times right now and ticking.
    show(dom.liveRuns, true);
    paintLiveTimes();
    startLiveClock();
  }

  // The times, once a second: the text only, never the rows.
  function paintLiveTimes() {
    if (!dom.liveRunsList) return;

    var byId = Object.create(null);
    liveRuns().forEach(function (run) {
      byId[runIdOf(run)] = run;
    });

    dom.liveRunsList
      .querySelectorAll("[data-live-time]")
      .forEach(function (node) {
        var run = byId[node.dataset.liveTime];
        if (run) node.textContent = liveTimeText(run);
      });
  }

  // Start the line's one-second clock, once.
  function startLiveClock() {
    if (state.liveTimer) return;
    state.liveTimer = window.setInterval(paintLiveTimes, 1000);
  }

  // Stop it.
  function stopLiveClock() {
    if (state.liveTimer) {
      window.clearInterval(state.liveTimer);
      state.liveTimer = null;
    }
  }

  // ─────────────────────────── shared helpers ───────────────────────────

  function setStatus(node, message, tone, url, linkLabel) {
    if (!node) return;

    // The text, and its tone.
    node.className = "status-line";
    if (tone) node.classList.add("is-" + tone);
    node.replaceChildren(document.createTextNode(message || ""));

    // A link, only for an http(s) address.
    var safe = httpUrl(url);
    if (!safe) return;

    node.appendChild(document.createTextNode(" "));
    node.appendChild(link(safe, linkLabel || "Open in GitHub Actions"));
  }

  // Never hand a server-provided string straight to href: a "javascript:" or
  // "data:" URL there would be a script-execution hole. Only absolute http(s)
  // survives this gate.
  function httpUrl(value) {
    if (typeof value !== "string" || !value) return "";

    var parsed;
    try {
      parsed = new URL(value);
    } catch (error) {
      return "";
    }

    // Only http and https.
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";

    return parsed.href;
  }

  // A link that opens in a new tab, without telling the other site where it
  // came from.
  function link(href, text) {
    var anchor = el("a", "run-link", text);
    anchor.href = href;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    return anchor;
  }

  // One of the icons drawn once in index.html's sprite.
  function svgIcon(name, className) {
    // An icon from the page's SVG sprite, hidden from screen readers.
    var svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "icon" + (className ? " " + className : ""));
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");

    var use = document.createElementNS(SVG_NS, "use");
    use.setAttribute("href", "#icon-" + name);
    svg.appendChild(use);

    return svg;
  }

  // The first letter in capitals.
  function capitalize(text) {
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
  }

  // "react-bank-cards" -> "React bank cards". Hyphens, underscores and
  // pluses are word breaks; a few spellings are fixed by hand.
  function wordsOf(text) {
    return String(text || "")
      .split(/[-_+\s]+/)
      .filter(Boolean)
      .map(function (word) {
        var lower = word.toLowerCase();
        return Object.prototype.hasOwnProperty.call(WORD_FIXES, lower)
          ? WORD_FIXES[lower]
          : lower;
      });
  }

  // A name in words: its parts split, fixed up (API, GraphQL…), first letter
  // capital.
  function humanize(text) {
    return capitalize(wordsOf(text).join(" "));
  }

  // Run payloads are lightly reshaped GitHub objects. Accept both the
  // camelCase this API prefers and the snake_case GitHub sends, so a change on
  // either side degrades to a missing detail instead of a blank row.
  function firstString() {
    for (var i = 0; i < arguments.length; i += 1) {
      var value = arguments[i];
      if (typeof value === "string" && value.trim()) return value.trim();
      if (typeof value === "number" && Number.isFinite(value)) {
        return String(value);
      }
    }
    return "";
  }

  // How long ago: seconds, minutes or hours, then the date.
  function relativeTime(value) {
    if (!value) return "";

    var when = new Date(value);
    if (Number.isNaN(when.getTime())) return "";

    var seconds = Math.round((Date.now() - when.getTime()) / 1000);

    if (seconds < 0) return "just now";
    if (seconds < 60) return seconds + "s ago";
    if (seconds < 3600) return Math.round(seconds / 60) + "m ago";
    if (seconds < 86400) return Math.round(seconds / 3600) + "h ago";

    return when.toLocaleDateString();
  }

  // A date and time, in the browser's format.
  function absoluteTime(value) {
    if (!value) return "";

    var when = new Date(value);
    return Number.isNaN(when.getTime()) ? "" : when.toLocaleString();
  }

  // Two digits.
  function pad(value) {
    return value < 10 ? "0" + value : String(value);
  }

  // A value in a readout, or — when there is none, with the full value as its
  // tooltip.
  function setReadout(node, value) {
    if (!node) return;
    node.textContent = value || "—";
    node.title = value || "";
  }

  // A count with its word: 1 run, 2 runs.
  function countLabel(value, one, many) {
    return value + " " + (value === 1 ? one : many);
  }

  // ────────────────────────────── run facts ──────────────────────────────

  function runIdOf(run) {
    return firstString(run && run.id, run && run.runId);
  }

  // A run's number.
  function runNumberOf(run) {
    return firstString(run && run.runNumber, run && run.run_number);
  }

  // A run's title, whichever field holds it.
  function rawRunTitle(run) {
    return firstString(
      run && run.displayTitle,
      run && run.display_title,
      run && run.name,
    );
  }

  // The title is also the History "Flow" column and the Dashboard row heading,
  // so the machine-readable identity suffix comes off before it is shown -
  // otherwise every row repeats "· requested by asaf-1" beside a column that
  // already says exactly that.
  function runTitleOf(run) {
    // The title before the requester marker, or with the dispatcher's name
    // taken off.
    var raw = rawRunTitle(run);
    var marker = raw ? raw.indexOf(TITLE_REQUESTER_MARKER) : -1;

    // > 0, never 0: a title that is nothing but the marker is not a title.
    if (marker > 0) return raw.slice(0, marker).trim() || "Test run";

    // Runs from before the workflow carried a requester read "<flow> · <actor>",
    // where the actor is this app's shared token owner - already reported in its
    // own right, and not the requester. Drop that suffix when it is exactly
    // that, and leave any other one alone.
    var dispatcher = runDispatcherOf(run);
    var suffix = dispatcher ? " · " + dispatcher : "";
    var trimmed =
      suffix &&
      raw.length > suffix.length &&
      raw.slice(-suffix.length) === suffix
        ? raw.slice(0, raw.length - suffix.length).trim()
        : raw;

    return trimmed || "Test run";
  }

  // ── who started this run ──
  //
  // Not `run.actor`. That is the account that dispatched the workflow, and this
  // app dispatches every run with one shared token, so it is the same login on
  // every row no matter who pressed the button. Printing it under "Started by"
  // was the defect: a wrong answer that looked like a right one.
  //
  // The requester travels on two channels, and this file reads both.
  //
  // The durable one is the run TITLE: `run-name` in the runner workflow appends
  // "· requested by <user>", and GitHub returns the title as `display_title`
  // with run metadata. It is the only caller-written string GitHub hands back,
  // so it is the only attribution that survives a reload, a second browser, or
  // a colleague opening the same run.
  //
  // The other is the run's `reason` input, which github.js writes as
  // "<user> via test runner[: <free text>]". GitHub does not return dispatch
  // inputs with run metadata, so that string reaches the browser only in the
  // response to our own POST /api/runs - hence the per-session map, which is
  // the fallback for a run this tab started that has no requester in its title.
  //
  // When neither carries a name the row says "unknown" rather than guessing. A
  // run started from GitHub's own UI, or from before the title carried one, is
  // exactly that case, and inventing an answer there repeats the old defect.

  function runDispatcherOf(run) {
    return firstString(run && run.actor, run && run.dispatchedBy);
  }

  // Splits the server's format. Anything else is a reason typed by somebody
  // starting the workflow straight from GitHub: keep it as free text and claim
  // no requester, rather than reading a name out of a string that has none.
  function parseAttributedReason(value) {
    // The reason, as one line.
    var text =
      typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";

    // None: nothing.
    if (!text) return null;

    // Before the marker is who asked; after it, their note.
    var marker = text.indexOf(ATTRIBUTION_MARKER);

    if (marker <= 0) return { requester: "", note: text };

    var rest = text.slice(marker + ATTRIBUTION_MARKER.length);

    return {
      requester: text.slice(0, marker).trim(),
      // The server joins the free text on with ": ", so drop that separator
      // and nothing else - the text itself is the operator's own words.
      note: (rest.charAt(0) === ":" ? rest.slice(1) : rest).trim(),
    };
  }

  // The requester is always last in the title, so the marker has to run to the
  // end of it. Three things follow from that, and they are the whole point: a
  // flow id can never fake the marker, because a flow id holds neither a space
  // nor a middle dot; a free-text reason can never be read as a name, because
  // the reason is not in the title at all; and a second, injected marker cannot
  // win, because the remainder then fails the shape test and the answer is "no
  // requester". It fails closed, not open.
  function parseTitleRequester(title) {
    // The name after the requester marker, if it is name-shaped.
    var text =
      typeof title === "string" ? title.replace(/\s+/g, " ").trim() : "";
    var marker = text.indexOf(TITLE_REQUESTER_MARKER);

    if (marker <= 0) return "";

    var token = text.slice(marker + TITLE_REQUESTER_MARKER.length);

    return TITLE_REQUESTER_SHAPE.test(token) ? token : "";
  }

  // Remember who asked for a run and why, keeping at most 200.
  function rememberAttribution(runId, reason) {
    var parsed = parseAttributedReason(reason);

    if (!runId || !parsed) return;

    if (!Object.prototype.hasOwnProperty.call(state.attribution, runId)) {
      state.attributionOrder.push(runId);
    }

    state.attribution[runId] = parsed;

    // Oldest first. Not pruned against the visible rows: the History filter
    // hides runs without ending them, and losing the requester because
    // somebody narrowed a filter would be a new way to answer "unknown".
    while (state.attributionOrder.length > MAX_ATTRIBUTIONS) {
      delete state.attribution[state.attributionOrder.shift()];
    }
  }

  // A reason carried on the run itself wins, so the day the API sends one every
  // row gets a requester without touching this code; otherwise what this tab
  // recorded when it dispatched. Null when neither exists.
  function attributionOf(run) {
    // From the run's own reason, or from what this page remembered.
    var fromRun = parseAttributedReason(
      firstString(run && run.reason, run && run.attributedReason),
    );

    if (fromRun) return fromRun;

    var id = runIdOf(run);

    return (id && state.attribution[id]) || null;
  }

  // The title wins: it is the copy that is still there after a reload.
  function runRequesterOf(run) {
    var fromTitle = parseTitleRequester(rawRunTitle(run));

    // From the title first, then from the reason.
    if (fromTitle) return fromTitle;

    var attribution = attributionOf(run);

    return attribution ? attribution.requester : "";
  }

  // The note the requester wrote.
  function runReasonNoteOf(run) {
    var attribution = attributionOf(run);

    return attribution ? attribution.note : "";
  }

  // What the cell means, spelled out on hover. Three states, because the two
  // sources are not equally durable and a reader deserves to know which one is
  // answering. The dispatching account is named here as exactly what it is,
  // which is the one place it belongs.
  function requesterTitle(run) {
    // The tooltip: who started it, and where that came from.
    var fromTitle = parseTitleRequester(rawRunTitle(run));

    if (fromTitle) {
      return (
        fromTitle +
        " started this run through the test runner. Recorded in the run's own " +
        "title, so it reads the same after a reload and in anybody's browser."
      );
    }

    var requester = runRequesterOf(run);

    if (requester) {
      return (
        requester +
        " started this run through the test runner, from this browser session. " +
        "The run itself does not carry the name, so a reload will lose it."
      );
    }

    // Neither: explain why GitHub can't say who pressed Run.
    var dispatcher = runDispatcherOf(run);

    return (
      "Not recorded. This runner starts every run with one shared GitHub " +
      "token, so GitHub reports " +
      (dispatcher ? "“" + dispatcher + "”" : "the token owner") +
      " as the actor for all of them, whoever pressed Run. A run started " +
      "before the run title carried a requester, or started from GitHub's own " +
      "UI without filling one in, has none to read."
    );
  }

  // When a run started, whichever field holds it.
  function runStartedAt(run) {
    return firstString(
      run && run.runStartedAt,
      run && run.run_started_at,
      run && run.createdAt,
      run && run.created_at,
    );
  }

  // When it last changed.
  function runEndedAt(run) {
    return firstString(run && run.updatedAt, run && run.updated_at);
  }

  // Its GitHub page, if the address is safe.
  function runUrl(run) {
    if (!run) return "";
    return httpUrl(firstString(run.htmlUrl, run.html_url, run.url));
  }

  // Its status and conclusion, in lower case.
  function runStatusOf(run) {
    return firstString(run && run.status).toLowerCase();
  }

  function runConclusionOf(run) {
    return firstString(run && run.conclusion).toLowerCase();
  }

  // Still going?
  function isActiveRun(run) {
    return runStatusOf(run) !== "completed";
  }

  // The server's verdict when it sent one (listRuns and getRun always do),
  // else the nearest thing GitHub's own fields can say.
  function outcomeOf(run) {
    // The server's outcome when it gives one; otherwise worked out from the
    // status and conclusion.
    var outcome = firstString(run && run.outcome).toLowerCase();

    if (OUTCOME_LABELS[outcome]) return outcome;

    if (isActiveRun(run)) {
      return runStatusOf(run) === "queued" ? "queued" : "running";
    }

    var conclusion = runConclusionOf(run);

    if (conclusion === "success") return "passed";
    if (conclusion === "failure") return "failed";
    if (conclusion === "cancelled") return "cancelled";

    return "infra";
  }

  // The outcome in words.
  function outcomeLabel(run) {
    return OUTCOME_LABELS[outcomeOf(run)] || "Unknown";
  }

  // The accent means "still going", green passed, red a test failure, grey a
  // pipeline problem that says nothing about the tests, and amber cancelled:
  // nobody is waiting on it and nothing failed.
  function toneForOutcome(outcome) {
    if (outcome === "passed") return "ok";
    if (outcome === "failed") return "bad";
    if (outcome === "infra") return "infra";
    if (outcome === "cancelled") return "warn";

    return "run";
  }

  // The colour for a run.
  function toneForRun(run) {
    return toneForOutcome(outcomeOf(run));
  }

  // The verdict as a pill: colour, icon and word together, so none of them
  // has to carry the meaning alone. A failure confirmed from the jobs is
  // filled in; a provisional one from the list stays outlined.
  function outcomePill(run, small) {
    // The outcome pill: coloured, with its icon and word, and the server's note
    // as its tooltip.
    var outcome = outcomeOf(run);
    var pill = el("span", "pill tone-" + toneForOutcome(outcome));

    if (small) pill.classList.add("pill-sm");
    if (outcome === "failed" && run && run.outcomePrecise === true) {
      pill.classList.add("is-precise");
    }

    pill.dataset.outcome = outcome;
    pill.appendChild(svgIcon(OUTCOME_ICONS[outcome] || "clock"));
    pill.appendChild(document.createTextNode(OUTCOME_LABELS[outcome]));

    var note = firstString(run && run.outcomeNote);
    if (note) pill.title = note;

    return pill;
  }

  // The flow a run was for: the first half of its title, which the workflow
  // writes as the flow id. "" for a title that does not hold one.
  function runFlowIdOf(run) {
    var title = runTitleOf(run);
    var sep = title.indexOf(" · ");
    var head = (sep > 0 ? title.slice(0, sep) : title).trim();

    return /^[a-z0-9][a-z0-9-]*$/.test(head) ? head : "";
  }

  // The flow a run was started for, if it is still in the catalog.
  function runFlowOf(run) {
    var id = runFlowIdOf(run);

    return id ? findFlow(id) : null;
  }

  // The run's name as a person reads it: the flow's plain label when the
  // catalog still has it, the title GitHub kept otherwise.
  function runDisplayName(run) {
    var flow = runFlowOf(run);

    return flow ? flowLabel(flow) : runTitleOf(run);
  }

  // A conclusion in words.
  function conclusionLabel(conclusion) {
    if (!conclusion) return "";
    return CONCLUSION_LABELS[conclusion] || conclusion;
  }

  // #number, or "run" and its id.
  function runLabel(run, fallbackId) {
    var number = runNumberOf(run);
    return number ? "#" + number : "run " + (fallbackId || runIdOf(run));
  }

  // A run in flight has no end time, so "now" is the honest right edge. The
  // figure only advances when the row re-renders, which the 5s poll is already
  // doing while anything is live.
  function durationSeconds(run) {
    var start = Date.parse(runStartedAt(run));
    if (!Number.isFinite(start)) return null;

    var end = isActiveRun(run) ? Date.now() : Date.parse(runEndedAt(run));
    if (!Number.isFinite(end) || end < start) return null;

    return Math.round((end - start) / 1000);
  }

  // Seconds as 45s, 3m 05s or 1h 20m.
  function clockText(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "—";
    if (seconds < 60) return seconds + "s";
    if (seconds < 3600) {
      return Math.floor(seconds / 60) + "m " + pad(seconds % 60) + "s";
    }

    return (
      Math.floor(seconds / 3600) +
      "h " +
      pad(Math.floor((seconds % 3600) / 60)) +
      "m"
    );
  }

  // How long a run took, or has taken so far.
  function durationText(run) {
    var seconds = durationSeconds(run);

    return seconds === null ? "—" : clockText(seconds);
  }

  // A span between two ISO times, for a job.
  function spanText(startedAt, completedAt) {
    var start = Date.parse(firstString(startedAt));
    if (!Number.isFinite(start)) return "";

    var end = completedAt ? Date.parse(firstString(completedAt)) : Date.now();
    if (!Number.isFinite(end) || end < start) return "";

    return clockText(Math.round((end - start) / 1000));
  }

  // "about 2 minutes": the words a person wants, not a stopwatch.
  function roughDuration(seconds) {
    if (!Number.isFinite(seconds)) return "a few minutes";
    if (seconds < 50) return "under a minute";
    if (seconds < 100) return "about a minute";

    return "about " + Math.round(seconds / 60) + " minutes";
  }

  // History is authoritative once it has been loaded; otherwise the only runs
  // this page knows about are the five on the Dashboard. Cancel is offered in
  // both places now, and without this fallback a cancel pressed by somebody who
  // has never opened History reports "run 33163908029" instead of "#4".
  function findRun(runId) {
    // A run from what this page already has: its open run page, the history, or
    // the dashboard's recent runs.
    var id = String(runId);

    // The run page's own copy is the freshest: it is polled on its own.
    if (state.detail[id] && state.detail[id].run) return state.detail[id].run;

    var pools = [state.runs];
    var stats = state.dashboard ? state.dashboard.stats : null;

    if (stats && Array.isArray(stats.recent)) pools.push(stats.recent);

    var hit = null;

    pools.forEach(function (pool) {
      if (hit) return;

      hit =
        pool.filter(function (run) {
          return runIdOf(run) === id;
        })[0] || null;
    });

    return hit;
  }

  // ───────────────────────────── run options ─────────────────────────────

  function restoreOptions() {
    // The run options saved in this browser.
    var saved = null;

    try {
      saved = JSON.parse(window.localStorage.getItem(OPTIONS_KEY) || "null");
    } catch (error) {
      saved = null; // private mode, disabled storage, or corrupt JSON
    }

    if (!saved || typeof saved !== "object") return;

    // Put each one back in the form.
    if (typeof saved.targetUrl === "string") {
      dom.targetUrl.value = saved.targetUrl;
    }
    // The environment list arrives with the catalog, so the choice is kept
    // here and applied by renderEnvironments() once the options exist.
    if (typeof saved.environment === "string") {
      state.savedEnvironment = saved.environment;
    }
    setSelect(dom.browser, saved.browser);
    setSelect(dom.retries, saved.retries);

    // Shards and workers are corrected rather than ignored. An earlier build of
    // this page offered 3, 5, 6 and 7, and those numbers are still sitting in
    // people's localStorage: setSelect on its own would silently leave the
    // select at its default while storage went on promising 7, so every later
    // visit restored the same undispatchable value. Blank shards is left blank -
    // that is "auto", not a count.
    var savedShards = saved.shards === undefined ? "" : String(saved.shards);
    var savedWorkers = saved.workers === undefined ? "" : String(saved.workers);
    var shards = savedShards === "" ? "" : snapToDispatchable(savedShards);
    var workers = snapToDispatchable(savedWorkers);

    setSelect(dom.shards, shards);
    if (workers) setSelect(dom.workers, workers);

    // Rewritten so the correction survives this visit instead of being made
    // again on the next one.
    if (savedShards !== shards || (workers && savedWorkers !== workers)) {
      persistOptions();
    }
  }

  // Snap a count down to a value the workflow's choice input accepts, the same
  // way snapToOption() in src/github.js does. "" for anything that is not a
  // usable count, which is how both "auto" and a junk stored value arrive.
  function snapToDispatchable(value) {
    // The largest of 1, 2, 4 or 8 that isn't more than the value.
    var wanted = Number(value);

    if (!Number.isFinite(wanted) || wanted < 1) return "";

    var chosen = DISPATCHABLE_COUNTS[0];

    DISPATCHABLE_COUNTS.forEach(function (option) {
      if (option <= wanted) chosen = option;
    });

    return String(chosen);
  }

  // What the server actually dispatched with. POST /api/runs answers with the
  // resolved options - snapped to the workflow's choice lists, clamped to the
  // flow's own shard cap, the target URL normalised - and this page used to
  // discard them, so a run requested at 7 shards executed at 4 while the form
  // still said 7 and persisted 7 for next time.
  //
  // Returns a sentence naming what the server changed, or "" when it used what
  // was asked for.
  function applyResolvedOptions(resolved) {
    if (!resolved || typeof resolved !== "object") return "";

    // The changes the server made to what was asked.
    var corrections = [];

    // Set one control to what the server used, noting the change.
    function reconcile(select, label, value) {
      if (!select || value === undefined || value === null) return;

      var next = String(value);
      var before = select.value;

      // "auto" is a standing instruction rather than a number: the server
      // resolved it against this flow's shard cap, and the next flow resolves
      // it differently. Pinning it to today's answer would quietly turn a
      // preference into a fixed count.
      if (select === dom.shards && before === "") return;
      if (before === next) return;

      setSelect(select, next);

      // Only claim a correction the select could actually take. A value it does
      // not offer means this page and the workflow have drifted apart, and
      // saying "now shows 16" while it shows 8 would be the original lie again.
      if (select.value === next) {
        corrections.push(label + " " + (before || "auto") + " → " + next);
      }
    }

    // Each option the server may have changed.
    reconcile(dom.environment, "environment", resolved.environment);
    reconcile(dom.browser, "browser", resolved.browser);
    reconcile(dom.shards, "shards", resolved.shards);
    reconcile(dom.retries, "retries", resolved.retries);
    reconcile(dom.workers, "workers", resolved.workers);

    // The server's own normalisation of the URL it pointed the browser at, so
    // the field shows the address that was really tested.
    if (typeof resolved.targetUrl === "string" && dom.targetUrl) {
      dom.targetUrl.value = resolved.targetUrl;
    }

    // Save the form as it is now.
    persistOptions();

    // A line saying what changed, if anything did.
    return corrections.length
      ? "Resolved by the server: " +
          corrections.join(", ") +
          ". The form now shows what ran."
      : "";
  }

  // The options the run is executing with, for the status line. Read from the
  // response rather than from the form, so it describes the run and not the
  // request.
  function optionSummary(resolved) {
    if (!resolved || typeof resolved !== "object") return "";

    // Browser, shards, workers and retries, in words.
    var parts = [];

    if (firstString(resolved.browser)) parts.push(String(resolved.browser));
    if (Number.isFinite(resolved.shards)) {
      parts.push(countLabel(resolved.shards, "shard", "shards"));
    }
    if (Number.isFinite(resolved.workers)) {
      parts.push(countLabel(resolved.workers, "worker", "workers"));
    }
    if (Number.isFinite(resolved.retries)) {
      parts.push(countLabel(resolved.retries, "retry", "retries"));
    }

    return parts.length ? "Running with " + parts.join(", ") + "." : "";
  }

  // Only accept a stored value that the select actually offers, so a stale or
  // hand-edited entry cannot smuggle an option the server would reject.
  function setSelect(select, value) {
    if (!select || value === undefined || value === null) return;

    // Pick the option with that value, if there is one.
    var wanted = String(value);
    for (var i = 0; i < select.options.length; i += 1) {
      if (select.options[i].value === wanted) {
        select.value = wanted;
        return;
      }
    }
  }

  // Save the run options in this browser, if storage allows, and refresh the
  // summary line.
  function persistOptions() {
    try {
      window.localStorage.setItem(
        OPTIONS_KEY,
        JSON.stringify({
          // The reason is deliberately not persisted: it describes one run,
          // and a stale reason on the next run is worse than an empty box.
          targetUrl: dom.targetUrl.value.trim(),
          environment: dom.environment ? dom.environment.value : "",
          browser: dom.browser.value,
          shards: dom.shards.value,
          retries: dom.retries.value,
          workers: dom.workers.value,
        }),
      );
    } catch (error) {
      // Storage being unavailable is not worth telling anyone about.
    }

    renderOptionsSummary();
  }

  // Back to the defaults, saved.
  function resetOptions() {
    dom.targetUrl.value = "";
    dom.browser.value = "chromium";
    dom.shards.value = "";
    dom.retries.value = "0";
    dom.workers.value = "2";
    dom.reason.value = "";
    state.savedEnvironment = "";
    renderEnvironments();
    updateReasonCount();
    persistOptions();
    dom.targetUrl.focus();
  }

  // How many characters the reason has.
  function updateReasonCount() {
    setText(dom.reasonCount, String(dom.reason.value.length));
  }

  // ── environments ──
  //
  // The list rides along with the catalog (/api/flows). The select is built
  // from it here and only here, so a config the server cannot read leaves a
  // select that says so rather than one quietly offering "pipeline".

  function environmentEntries() {
    var env = state.environments || {};

    return Array.isArray(env.entries) ? env.entries : [];
  }

  // The environment picked in the form.
  function currentEnvironment() {
    var name = dom.environment ? dom.environment.value : "";

    return (
      environmentEntries().filter(function (entry) {
        return entry && entry.name === name;
      })[0] || null
    );
  }

  // The environment dropdown: one option per environment, or a placeholder
  // while loading or after a failure.
  function renderEnvironments() {
    if (!dom.environment) return;

    var env = state.environments || {};
    var entries = environmentEntries();
    var wanted = dom.environment.value || state.savedEnvironment || "";
    var fragment = document.createDocumentFragment();

    // No list yet: loading, or unavailable.
    if (!entries.length) {
      var missing = el(
        "option",
        null,
        firstString(env.error) ? "unavailable" : "loading…",
      );
      missing.value = "";
      fragment.appendChild(missing);
    }

    // One option per environment.
    entries.forEach(function (entry) {
      var option = el("option", null, firstString(entry.label, entry.name));
      option.value = entry.name;
      fragment.appendChild(option);
    });

    // Put them in; disabled when there are none.
    dom.environment.replaceChildren(fragment);
    dom.environment.disabled = !entries.length;

    // Keep the one picked (or saved) when it still exists, otherwise the
    // default.
    var names = entries.map(function (entry) {
      return entry.name;
    });

    dom.environment.value =
      names.indexOf(wanted) !== -1 ? wanted : firstString(env.default);

    // Then the hints and the summary.
    updateEnvironmentHints();
    renderOptionsSummary();
  }

  // The hints under the environment and target URL fields.
  function updateEnvironmentHints() {
    var env = state.environments || {};
    var entry = currentEnvironment();

    // Why the list is missing, or the environment's description.
    if (firstString(env.error)) {
      setText(
        dom.environmentHint,
        "The environment list could not be read: " + env.error,
      );
    } else if (entry) {
      setText(dom.environmentHint, firstString(entry.description));
    } else {
      setText(dom.environmentHint, "");
    }

    // Where the environment is, or what a blank URL means.
    var baseUrl = entry ? httpUrl(firstString(entry.baseURL)) : "";

    setText(
      dom.targetHint,
      baseUrl
        ? "This environment is at " +
            baseUrl +
            ". Leave the URL blank to use it."
        : "Blank lets the pipeline build and serve the site itself. A URL points the run at a host you name.",
    );
  }

  // The one line on the closed options card: what a run will use.
  function renderOptionsSummary() {
    if (!dom.optionsSummary) return;

    // Browser, where it runs, shards, and retries when there are any.
    var entry = currentEnvironment();
    var target = dom.targetUrl.value.trim();
    var where = target
      ? target
      : entry
        ? firstString(entry.label, entry.name)
        : "pipeline";
    var parts = [
      capitalize(dom.browser.value || "chromium"),
      where,
      dom.shards.value ? dom.shards.value + " shards" : "auto shards",
    ];

    if (Number(dom.retries.value) > 0) {
      parts.push(countLabel(Number(dom.retries.value), "retry", "retries"));
    }

    setText(dom.optionsSummary, parts.join(" · "));
  }

  // Returns the run options, or throws with a message meant for the operator.
  function readOptions() {
    // A target URL must be an absolute http(s) address.
    var targetUrl = dom.targetUrl.value.trim();

    if (targetUrl) {
      var parsed;
      try {
        parsed = new URL(targetUrl);
      } catch (error) {
        throw new Error(
          "Target URL must be an absolute URL, for example " +
            "https://staging.example.com. Leave it blank to let the pipeline " +
            "serve the site.",
        );
      }

      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("Target URL must use http or https.");
      }
    }

    // The options to send.
    var options = {
      browser: dom.browser.value,
      retries: Number(dom.retries.value),
      workers: Number(dom.workers.value),
      targetUrl: targetUrl,
      reason: dom.reason.value.replace(/\s+/g, " ").trim(),
    };

    // Sent only when a real choice exists: blank lets the plan job resolve
    // the configured default, which is what the server does with an absent
    // field too.
    if (dom.environment && dom.environment.value) {
      options.environment = dom.environment.value;
    }

    // "auto" means "let the flow's own maxShards decide", which the API
    // expresses as the field being absent.
    if (dom.shards.value) options.shards = Number(dom.shards.value);

    return options;
  }

  // ────────────────────────────── flow list ──────────────────────────────

  // Where a message about a run belongs: on the screen the click came from.
  function statusFor(origin) {
    if (origin === "dashboard") return dom.quickStatus;
    if (origin === "history") return dom.historyStatus;
    if (origin === "view") return dom.runViewStatus;

    return dom.runStatus;
  }

  // Can this server start runs at all?
  function dispatchBlocked() {
    return Boolean(state.dispatch && state.dispatch.configured === false);
  }

  // A flow's name, or its id.
  function flowName(flow) {
    return firstString(flow && flow.name, flow && flow.id) || "flow";
  }

  // The flow in plain words. A curated suite carries its own label; a single
  // check is named by its block's title; a page is read off its name, with
  // the area prefix dropped and the bank prefixes folded into the section
  // heading they sit under.
  function flowLabel(flow) {
    // Its own label first.
    if (!flow) return "flow";

    var label = firstString(flow.label);
    if (label) return label;

    var name = flowName(flow);

    // A single check: its describe title, or the part after " > ".
    if (flow.kind === "suite") {
      var title = firstString(flow.title);
      if (title) return title;

      var mark = name.indexOf(" > ");
      if (mark !== -1) return humanize(name.slice(mark + 3));
    }

    // Otherwise the name after its folder, with the bank prefixes taken off, in
    // words.
    var colon = name.indexOf(":");
    var rest = colon === -1 ? name : name.slice(colon + 1);

    rest = rest
      .replace(/^react-bank-/, "")
      .replace(/^api-bank-?/, "")
      .replace(/^bank-/, "");

    if (!rest) rest = "core";

    return humanize(rest);
  }

  // The line under the label: what the flow checks, in prose when discovery
  // found a sentence at the top of the spec, the cost hint otherwise.
  function flowSummary(flow) {
    return firstString(flow && flow.summary, flow && flow.description);
  }

  // For a single check: the page it lives in.
  function flowParent(flow) {
    if (!flow || flow.kind !== "suite" || !flow.path) return null;

    return (
      state.flows.filter(function (candidate) {
        return candidate.kind === "spec" && candidate.path === flow.path;
      })[0] || null
    );
  }

  // A flow, by its id.
  function findFlow(flowId) {
    return (
      state.flows.filter(function (flow) {
        return flow.id === flowId;
      })[0] || null
    );
  }

  // The area a flow belongs to, by its name.
  function areaOf(flow) {
    var name = flowName(flow);

    return (
      AREAS.filter(function (area) {
        return area.test.test(name);
      })[0] || OTHER_AREA
    );
  }

  // A flow's icon and colour: its own for a suite, its area's otherwise.
  function iconFor(flow) {
    if (flow.kind === "group") {
      return GROUP_ICONS[flow.id] || { icon: "layers", tone: "" };
    }

    var area = areaOf(flow);

    return {
      icon: flow.kind === "suite" ? "target" : area.icon,
      tone: area.tone,
    };
  }

  // Does a flow match the filter? Every word must appear in its names, text,
  // area, runner or tags.
  function matchesFilter(flow, needle) {
    if (!needle) return true;

    // Everything the filter searches.
    var haystack = [
      flow.id,
      flow.name,
      flowLabel(flow),
      flow.summary,
      flow.title,
      flow.description,
      flow.area,
      areaOf(flow).label,
      flow.runner,
      flow.kind,
      Array.isArray(flow.tags) ? flow.tags.join(" ") : "",
    ]
      .join(" ")
      .toLowerCase();

    // Every whitespace-separated word must appear: "bank cards" narrows
    // instead of widening, which is what a search box should do.
    return needle.split(/\s+/).every(function (word) {
      return haystack.indexOf(word) !== -1;
    });
  }

  // A number, or 0.
  function numberOf(value) {
    var number = Number(value);
    return Number.isFinite(number) ? number : 0;
  }

  // ── what the picker knows about each flow ──

  // The newest run of this flow, from whatever run lists are loaded.
  function lastRunFor(flowId) {
    // Look in the history and the dashboard's recent runs.
    var pools = [state.runs];
    var stats = state.dashboard ? state.dashboard.stats : null;

    if (stats && Array.isArray(stats.recent)) pools.push(stats.recent);

    var best = null;
    var bestAt = -1;

    // The newest run of that flow.
    pools.forEach(function (pool) {
      pool.forEach(function (run) {
        if (runFlowIdOf(run) !== flowId) return;

        var at = Date.parse(runStartedAt(run));
        if (!Number.isFinite(at)) at = 0;

        if (at > bestAt) {
          best = run;
          bestAt = at;
        }
      });
    });

    return best;
  }

  // How long a run will take: the last finished run of this flow when there
  // is one, a rule of thumb otherwise. Says which.
  function estimateFor(flow, shards) {
    // Last time's length, when it last passed or failed.
    var last = lastRunFor(flow.id);

    if (last && !isActiveRun(last)) {
      var outcome = outcomeOf(last);
      var seconds = durationSeconds(last);

      if ((outcome === "passed" || outcome === "failed") && seconds) {
        return { seconds: seconds, basis: "last time" };
      }
    }

    // A unit-test flow: about the setup time.
    if (flow.runner === "vitest") {
      return { seconds: SETUP_SECONDS, basis: "estimate" };
    }

    // A load test: the setup time plus the stage's own length.
    if (flow.runner === "k6") {
      return {
        seconds: SETUP_SECONDS + (numberOf(flow.seconds) || 0),
        basis: "estimate",
      };
    }

    // Otherwise setup, plus the tests' time shared over the machines, plus the
    // report when sharded.
    var tests = numberOf(flow.testCount);
    var machines = Math.max(
      1,
      Number(shards) || Math.min(numberOf(flow.maxShards) || 1, 8),
    );
    var total =
      SETUP_SECONDS +
      Math.ceil((tests * SECONDS_PER_TEST) / machines) +
      (machines > 1 ? REPORT_SECONDS : 0);

    return { seconds: total, basis: "estimate" };
  }

  // One small fact under a flow: an icon and a few words.
  function fact(icon, text, tone, testid) {
    var node = el("span", "flow-fact" + (tone ? " is-" + tone : ""));
    node.appendChild(svgIcon(icon));
    node.appendChild(document.createTextNode(text));
    if (testid) node.dataset.testid = testid;
    return node;
  }

  // A flow's facts: how many tests, how long it takes, and how its last run
  // went.
  function flowFacts(flow) {
    var facts = el("span", "flow-facts");

    var tests = numberOf(flow.testCount);
    facts.appendChild(
      fact(
        "target",
        flow.testCount === null || flow.testCount === undefined
          ? flow.runner === "vitest"
            ? "unit tests"
            : flow.runner === "k6"
              ? "load test"
              : "count unknown"
          : countLabel(tests, "test", "tests"),
        "",
        "flow-tests",
      ),
    );

    // How long it takes.
    var estimate = estimateFor(flow);
    facts.appendChild(
      fact("clock", roughDuration(estimate.seconds), "", "flow-time"),
    );

    // Its last run, or "Never run".
    var last = lastRunFor(flow.id);

    if (last) {
      var outcome = outcomeOf(last);
      var when = relativeTime(runStartedAt(last));
      var words = isActiveRun(last)
        ? OUTCOME_LABELS[outcome] + " now"
        : OUTCOME_LABELS[outcome].toLowerCase() + (when ? " " + when : "");

      facts.appendChild(
        fact(
          OUTCOME_ICONS[outcome] || "clock",
          capitalize(words),
          toneForOutcome(outcome),
          "flow-last",
        ),
      );
    } else {
      facts.appendChild(fact("clock", "Never run", "", "flow-last"));
    }

    return facts;
  }

  // The one Run control, built for every card and row, so there is a single
  // answer to "is a run already starting?" and a single place that knows
  // dispatch is off.
  function runButton(flow, testid) {
    // The Run button for a flow; disabled when runs can't start, or while one
    // is starting.
    var button = el("button", "btn btn-run");
    button.type = "button";
    button.dataset.testid = testid;
    button.dataset.flowId = flow.id;
    button.appendChild(svgIcon("play"));
    button.appendChild(document.createTextNode("Run"));
    button.setAttribute("aria-label", "Run " + flowLabel(flow));

    if (dispatchBlocked()) {
      button.disabled = true;
      button.title = "Runs are disabled: this server cannot start a workflow.";
    } else if (state.starting) {
      button.disabled = true;
      if (state.starting === flow.id) {
        button.replaceChildren(document.createTextNode("Starting…"));
      }
    }

    return button;
  }

  // A flow's icon, in its coloured box.
  function flowIcon(flow, className) {
    var spec = iconFor(flow);
    var box = el("span", "flow-icon" + (spec.tone ? " tone-" + spec.tone : ""));
    if (className) box.classList.add(className);
    box.appendChild(svgIcon(spec.icon));
    return box;
  }

  // A suite, a page or a single check, as a row.
  function flowRow(flow, options) {
    // The row itself.
    var row = el("div", "flow-row");
    row.dataset.flowId = flow.id;
    row.dataset.testid = options.prefix + "-row";
    if (state.starting === flow.id) row.classList.add("is-starting");

    // Its icon.
    row.appendChild(flowIcon(flow));

    // Its name, on a line that also holds its warning mark, so the name
    // itself stays only the name.
    var text = el("div", "flow-row-text");
    var nameLine = el("span", "flow-name-line");
    var label = el("span", "flow-label", flowLabel(flow));
    label.dataset.testid = "flow-name";
    nameLine.appendChild(label);
    text.appendChild(nameLine);

    // Its summary, naming the parent page for a single check.
    var parent = flowParent(flow);
    var summaryText = flowSummary(flow);
    // A block's description quotes the block's own title, which is already
    // the row's label, so the quote comes out and the page it lives in goes
    // in front.
    var subText = parent
      ? "In " +
        flowLabel(parent) +
        " · " +
        summaryText.replace(/ in "[^"]*"/, "")
      : summaryText;
    var sub = el("span", "flow-summary", subText);
    sub.dataset.testid = "flow-summary";
    sub.title = flow.id + (summaryText ? "\n" + summaryText : "");
    text.appendChild(sub);

    // A warning flag after the name.
    if (flow.warning) {
      var flag = el("span", "flow-flag", " !");
      flag.dataset.testid = "flow-warning";
      flag.title = flow.warning;
      nameLine.appendChild(flag);
    }

    row.appendChild(text);

    // Its facts, and Run.
    var side = el("div", "flow-row-side");
    side.appendChild(flowFacts(flow));
    side.appendChild(runButton(flow, options.runTestid));
    row.appendChild(side);

    return row;
  }

  // The suites under their test type's heading (Functional, Non-Functional,
  // Performance, AI Agents), as a list of rows exactly like Pages and Single
  // checks (Asaf, 2026-11-20: "i want something like the pages list").
  function suiteSections(flows, options) {
    var fragment = document.createDocumentFragment();
    var buckets = Object.create(null);

    flows.forEach(function (flow) {
      var category = categoryOf(flow);
      if (!buckets[category.key]) {
        buckets[category.key] = { category: category, flows: [] };
      }
      buckets[category.key].flows.push(flow);
    });

    SUITE_CATEGORIES.concat([OTHER_CATEGORY]).forEach(function (category) {
      var bucket = buckets[category.key];
      if (!bucket) return;

      var section = el("section", "flow-section");
      section.dataset.testid = "suite-section";
      section.dataset.category = category.key;

      var head = el("h4", "flow-section-head");
      head.appendChild(svgIcon(category.icon));
      head.appendChild(document.createTextNode(category.label));
      head.appendChild(document.createTextNode(" "));
      head.appendChild(
        el(
          "span",
          "flow-section-count",
          countLabel(bucket.flows.length, "suite", "suites"),
        ),
      );
      section.appendChild(head);
      var rows = el("div", "flow-rows");
      bucket.flows.forEach(function (flow) {
        rows.appendChild(flowRow(flow, options));
      });
      section.appendChild(rows);
      fragment.appendChild(section);
    });

    return fragment;
  }

  // Pages and checks, grouped under the area of the site they belong to.
  function flowSections(flows, options) {
    // The flows, grouped by area.
    var fragment = document.createDocumentFragment();
    var buckets = Object.create(null);

    flows.forEach(function (flow) {
      var area = areaOf(flow);
      if (!buckets[area.key]) buckets[area.key] = { area: area, flows: [] };
      buckets[area.key].flows.push(flow);
    });

    // One section per area, in the set order: a heading with its count, then a
    // row per flow.
    AREAS.concat([OTHER_AREA]).forEach(function (area) {
      var bucket = buckets[area.key];
      if (!bucket) return;

      var section = el("section", "flow-section");
      section.dataset.testid = "flow-section";
      section.dataset.area = area.key;

      var head = el("h4", "flow-section-head");
      head.appendChild(svgIcon(area.icon));
      head.appendChild(document.createTextNode(area.label));
      head.appendChild(document.createTextNode(" "));
      head.appendChild(
        el(
          "span",
          "flow-section-count",
          countLabel(bucket.flows.length, options.one, options.many),
        ),
      );
      section.appendChild(head);

      var rows = el("div", "flow-rows");
      bucket.flows.forEach(function (flow) {
        rows.appendChild(flowRow(flow, options));
      });
      section.appendChild(rows);

      fragment.appendChild(section);
    });

    return fragment;
  }

  // A level by its kind (Suites, Pages, Single checks).
  function levelOf(kind) {
    return (
      LEVELS.filter(function (level) {
        return level.kind === kind;
      })[0] || LEVELS[0]
    );
  }

  // ── the two dropdowns ──
  //
  // The first narrows to one Type or one Part of the bank, the second to one
  // heading of the list. Both work with the search, and the level buttons
  // count with them.

  // A suite's heading (Functional, Non-Functional, Performance, AI Agents).
  function categoryOf(flow) {
    return (
      SUITE_CATEGORIES.filter(function (candidate) {
        return candidate.key === flow.category;
      })[0] || OTHER_CATEGORY
    );
  }

  // The headings a level's list has: categories for suites, areas otherwise.
  function sectionsFor(kind) {
    return kind === "group"
      ? SUITE_CATEGORIES.concat([OTHER_CATEGORY])
      : AREAS.concat([OTHER_AREA]);
  }

  // The heading a flow sits under.
  function sectionOf(flow) {
    return flow.kind === "group" ? categoryOf(flow).key : areaOf(flow).key;
  }

  // The page a flow belongs to, by catalog name: its own for a page, the part
  // before " > " for a single check.
  function pageName(flow) {
    var name = flowName(flow);
    var mark = name.indexOf(" > ");
    return mark === -1 ? name : name.slice(0, mark);
  }

  // Does a flow fit one Type choice? By tag, by runner, by suite id, or by
  // its page's name, whichever the choice names.
  function fitsType(flow, type) {
    if (type.tag) {
      return Array.isArray(flow.tags) && flow.tags.indexOf(type.tag) !== -1;
    }
    if (type.runner && flow.runner === type.runner) return true;
    if (flow.kind === "group") {
      return Boolean(type.suites) && type.suites.indexOf(flow.id) !== -1;
    }
    return Boolean(type.page) && type.page.test(pageName(flow));
  }

  // Does a page or a single check fit one Part of the bank? Its page's name
  // after the folder ("react-bank-backoffice"). Never a suite.
  function fitsTopic(flow, topic) {
    if (flow.kind === "group") return false;
    var name = pageName(flow);
    return topic.page.test(name.slice(name.indexOf(":") + 1));
  }

  // The first dropdown's value ("type:e2e", "topic:cards") as its line and
  // choice, or null for "All" or a value no list has.
  function pickChoice(value) {
    var mark = String(value || "").indexOf(":");
    if (mark === -1) return null;
    var line = value.slice(0, mark);
    var key = value.slice(mark + 1);
    var list =
      line === "type" ? PICK_TYPES : line === "topic" ? PICK_TOPICS : [];
    var choice = list.filter(function (candidate) {
      return candidate.key === key;
    })[0];
    return choice ? { line: line, choice: choice } : null;
  }

  // Does a flow fit a parsed choice?
  function fitsChoice(flow, picked) {
    return picked.line === "type"
      ? fitsType(flow, picked.choice)
      : fitsTopic(flow, picked.choice);
  }

  // The first dropdown's choice where it exists at a level: a Part of the bank
  // does not exist on Suites.
  function pickAt(kind) {
    var picked = pickChoice(state.pick);
    if (!picked) return null;
    return picked.line === "topic" && kind === "group" ? null : picked;
  }

  // The second dropdown's heading where it exists at a level: suites have
  // their own headings, pages and single checks share theirs.
  function sectionAt(kind) {
    if (!state.section) return "";
    return (kind === "group") === (state.level === "group")
      ? state.section
      : "";
  }

  // The flows of one kind that match the search and the dropdowns. `skip`
  // leaves dropdowns out, so each can count its own choices: "pick" leaves
  // out both (the second follows the first), "section" only the second.
  function flowsAtLevel(kind, needle, skip) {
    var picked = skip === "pick" ? null : pickAt(kind);
    var section = skip ? "" : sectionAt(kind);

    return state.flows.filter(function (flow) {
      return (
        flow.kind === kind &&
        matchesFilter(flow, needle) &&
        (!picked || fitsChoice(flow, picked)) &&
        (!section || sectionOf(flow) === section)
      );
    });
  }

  // Is either dropdown narrowing the open level?
  function dropdownsActive() {
    return Boolean(pickAt(state.level) || sectionAt(state.level));
  }

  // One <option>, with its count.
  function pickOption(value, label, count) {
    var option = el("option", null, label + " (" + count + ")");
    option.value = value;
    return option;
  }

  // Puts a dropdown's options in only when they changed, then its value. The
  // list redraws when a run starts or ends; rebuilding an unchanged dropdown
  // then would close it under the person who has it open.
  function fillSelect(select, fragment, value) {
    var signature = Array.prototype.map
      .call(fragment.querySelectorAll("option, optgroup"), function (node) {
        return node.tagName === "OPTGROUP"
          ? "#" + node.label
          : node.value + "=" + node.textContent;
      })
      .join("|");

    if (select.dataset.signature !== signature) {
      select.replaceChildren(fragment);
      select.dataset.signature = signature;
    }
    if (select.value !== value) select.value = value;
  }

  // Both dropdowns, rebuilt from the catalog for the open level: each choice
  // with its count; a choice with nothing in it is left out unless it is the
  // one chosen, which shows its 0 rather than vanish under the person.
  function renderPicks(needle) {
    if (!dom.flowPick || !dom.flowSection) return;

    var level = levelOf(state.level);

    // The first: "All", then the Type choices, then (not on Suites) the Parts
    // of the bank. It counts as if neither dropdown were set.
    var pool = flowsAtLevel(state.level, needle, "pick");
    var first = document.createDocumentFragment();
    first.appendChild(pickOption("", "All " + level.many, pool.length));

    var lines = [{ label: "Type", line: "type", list: PICK_TYPES }];
    if (state.level !== "group") {
      lines.push({
        label: "Part of the bank",
        line: "topic",
        list: PICK_TOPICS,
      });
    }

    lines.forEach(function (line) {
      var group = el("optgroup");
      group.label = line.label;
      line.list.forEach(function (choice) {
        var value = line.line + ":" + choice.key;
        var count = pool.filter(function (flow) {
          return fitsChoice(flow, { line: line.line, choice: choice });
        }).length;
        if (count || value === state.pick) {
          group.appendChild(pickOption(value, choice.label, count));
        }
      });
      if (group.children.length) first.appendChild(group);
    });

    fillSelect(dom.flowPick, first, pickAt(state.level) ? state.pick : "");

    // The second: "All sections", then the headings left after the first.
    var left = flowsAtLevel(state.level, needle, "section");
    var second = document.createDocumentFragment();
    second.appendChild(pickOption("", "All sections", left.length));

    sectionsFor(state.level).forEach(function (section) {
      var count = left.filter(function (flow) {
        return sectionOf(flow) === section.key;
      }).length;
      if (count || section.key === state.section) {
        second.appendChild(pickOption(section.key, section.label, count));
      }
    });

    fillSelect(dom.flowSection, second, sectionAt(state.level));
  }

  // Clear filters: both dropdowns and the search, so the whole level shows.
  function clearFilters() {
    state.pick = "";
    state.section = "";
    state.filter = "";
    if (dom.flowFilter) dom.flowFilter.value = "";
    renderFlows();
  }

  // The level switch, with the number of matches at each level, so a search
  // that finds nothing here still shows where it would find something.
  function renderLevels() {
    if (!dom.pickerLevels) return;

    // The filter, and a button per level with its count.
    var needle = state.filter.trim().toLowerCase();
    var fragment = document.createDocumentFragment();

    LEVELS.forEach(function (level) {
      var button = el("button", "level-btn");
      button.type = "button";
      button.dataset.level = level.kind;
      button.dataset.testid = "picker-level-" + level.kind;
      button.setAttribute(
        "aria-pressed",
        level.kind === state.level ? "true" : "false",
      );
      button.appendChild(svgIcon(level.icon));
      button.appendChild(document.createTextNode(level.label));

      var count = el(
        "span",
        "level-count",
        String(flowsAtLevel(level.kind, needle).length),
      );
      count.dataset.testid = "picker-count-" + level.kind;
      button.appendChild(count);

      fragment.appendChild(button);
    });

    // Put them in, with the level's note.
    dom.pickerLevels.replaceChildren(fragment);
    setText(dom.pickerLevelNote, levelOf(state.level).note);
  }

  // The flow list for the chosen level: the count, then cards for suites or
  // sections for the rest.
  function renderFlows() {
    if (!dom.flowList) return;

    renderLevels();

    // The level, the filter, and the flows before and after filtering.
    var level = levelOf(state.level);
    var needle = state.filter.trim().toLowerCase();
    var narrowed = dropdownsActive();
    var all = flowsAtLevel(state.level, "", "pick");
    var visible = flowsAtLevel(state.level, needle);

    // The two dropdowns, from the same counts.
    renderPicks(needle);

    // How many, and of how many.
    setText(
      dom.flowCount,
      needle || narrowed
        ? visible.length +
            " of " +
            countLabel(all.length, level.one, level.many)
        : countLabel(all.length, level.one, level.many),
    );

    // The catalog's totals, as a tooltip.
    if (state.totals && dom.flowCount) {
      dom.flowCount.title =
        "Catalog totals: " +
        [
          state.totals.flows ? state.totals.flows + " flows" : "",
          state.totals.specFiles ? state.totals.specFiles + " spec files" : "",
          state.totals.e2eTests ? state.totals.e2eTests + " tests" : "",
        ]
          .filter(Boolean)
          .join(", ");
    }

    var fragment = document.createDocumentFragment();

    // No flows at all: why.
    if (!state.flows.length) {
      fragment.appendChild(
        el(
          "p",
          "empty",
          state.flowsError
            ? "No flows loaded. The reason is above; Refresh tries again."
            : "The catalog is empty. Push a spec and it appears here by itself.",
        ),
      );
    } else if (!visible.length) {
      // Nothing matches: say so, and which other level has matches.
      var empty = el("p", "empty");
      empty.dataset.testid = "flow-list-empty";
      empty.appendChild(
        document.createTextNode(
          "No " +
            level.many +
            " match" +
            (needle ? " “" + state.filter.trim() + "”" : "") +
            (narrowed ? (needle ? " with" : "") + " the filters chosen" : "") +
            ".",
        ),
      );

      var elsewhere = LEVELS.filter(function (other) {
        return (
          other.kind !== state.level && flowsAtLevel(other.kind, needle).length
        );
      });

      if (elsewhere.length) {
        empty.appendChild(document.createTextNode(" Try "));
        elsewhere.forEach(function (other, index) {
          if (index) empty.appendChild(document.createTextNode(" or "));
          empty.appendChild(el("strong", null, other.label.toLowerCase()));
        });
        empty.appendChild(document.createTextNode(" above."));
      }

      // With a dropdown set, one click brings the whole level back.
      if (narrowed) {
        empty.appendChild(document.createTextNode(" "));
        var clear = el("button", "btn btn-tiny", "Clear filters");
        clear.type = "button";
        clear.dataset.testid = "flow-filters-clear";
        clear.addEventListener("click", clearFilters);
        empty.appendChild(clear);
      }

      fragment.appendChild(empty);
    } else if (state.level === "group") {
      fragment.appendChild(
        suiteSections(visible, {
          prefix: "flow",
          runTestid: "flow-run",
        }),
      );
    } else {
      fragment.appendChild(
        flowSections(visible, {
          prefix: "flow",
          runTestid: "flow-run",
          one: level.one,
          many: level.many,
        }),
      );
    }

    // Put it in.
    dom.flowList.replaceChildren(fragment);
  }

  // Toggling in place instead of re-rendering keeps focus on the button the
  // operator just pressed, which matters for keyboard and screen-reader use.
  // Both the catalog and the dashboard's suites start runs, so both have to
  // agree about whether one is already starting.
  function paintRunButtons() {
    // Every Run button on the page.
    var selector = '[data-testid="flow-run"], [data-testid="quick-run"]';

    // Lock them all while a run is starting; the one starting says so.
    document.querySelectorAll(selector).forEach(function (button) {
      var mine = button.dataset.flowId === state.starting;
      var host = button.closest(".flow-row");

      button.disabled = Boolean(state.starting) || dispatchBlocked();
      button.classList.toggle("is-starting", mine);

      if (mine) {
        button.replaceChildren(document.createTextNode("Starting…"));
      } else if (!button.querySelector("svg")) {
        button.replaceChildren(svgIcon("play"), document.createTextNode("Run"));
      }

      if (host) host.classList.toggle("is-starting", mine);
    });
  }

  // A level button switches the list.
  function onLevelClick(event) {
    var button = event.target.closest("[data-level]");
    if (!button) return;

    // Moving between Suites and the other two changes the list's headings
    // (both have an "agents" and an "other", meaning different things).
    var headingsChange =
      (state.level === "group") !== (button.dataset.level === "group");
    state.level = button.dataset.level;

    // A choice that does not exist on the new level goes back to "All": a
    // Part of the bank on Suites, or a heading from the other kind of list.
    if (!pickAt(state.level)) state.pick = "";
    if (headingsChange) state.section = "";

    renderFlows();
  }

  // The first dropdown: a Type or a Part of the bank. The second follows it:
  // a heading that has nothing left under the new choice goes back to "All".
  function onPickChange(event) {
    state.pick = event.target.value;

    var needle = state.filter.trim().toLowerCase();
    if (state.section && !flowsAtLevel(state.level, needle).length) {
      state.section = "";
    }

    renderFlows();
  }

  // The second dropdown: one heading of the list.
  function onSectionChange(event) {
    state.section = event.target.value;
    renderFlows();
  }

  // A Run button in the list opens the confirm dialog.
  function onFlowListClick(event) {
    var button = event.target.closest('[data-testid="flow-run"]');
    if (!button || button.disabled) return;

    openConfirm(button.dataset.flowId, "run");
  }

  // The dashboard's quick runs: Retry reloads the flows; Run opens the confirm
  // dialog.
  function onQuickRunClick(event) {
    var retry = event.target.closest('[data-testid="quick-retry"]');

    // Retry: load the flows again.
    if (retry && !retry.disabled) {
      // Deliberately not quiet: this click is a person asking for the catalog,
      // so a second failure has to be visible rather than swallowed.
      submitting(retry, true, "…");
      loadFlows({ quiet: false });
      return;
    }

    // Run.
    var button = event.target.closest('[data-testid="quick-run"]');
    if (!button || button.disabled) return;

    openConfirm(button.dataset.flowId, "dashboard");
  }

  // ───────────────────────────── confirm ─────────────────────────────
  //
  // One question before a real run starts: what will run, where, and roughly
  // how long. The answer is read from the options form, so what the dialog
  // says is what the request will carry.

  function confirmFact(list, key, value, className, testid) {
    var dt = el("dt", null, key);
    var dd = el("dd", className, value);
    if (testid) dd.dataset.testid = testid;
    list.appendChild(dt);
    list.appendChild(dd);
  }

  // The confirm dialog for a flow: what it runs, where, on which browser, on
  // how many machines, and how long it takes.
  function openConfirm(flowId, origin) {
    if (state.starting) return;

    // Where to report, and the flow.
    var statusNode = statusFor(origin);
    var flow = findFlow(flowId);

    // Gone from the catalog: say so.
    if (!flow) {
      setStatus(
        statusNode,
        "That flow is no longer in the catalog. Refresh the catalog.",
        "bad",
      );
      return;
    }

    // Runs disabled: say so.
    if (dispatchBlocked()) {
      setStatus(
        statusNode,
        "Runs are disabled on this instance. The reasons are at the top of the page.",
        "bad",
      );
      return;
    }

    // No dialog support: start straight away.
    if (!dom.confirm || typeof dom.confirm.showModal !== "function") {
      // A browser without <dialog>: start straight away, as before.
      startRun(flowId, origin);
      return;
    }

    // Remember what is being confirmed.
    state.confirm = { flowId: flowId, origin: origin };

    // The title, and what it checks.
    setText(dom.confirmTitle, "Run " + flowLabel(flow) + "?");
    setText(
      dom.confirmWhat,
      flowSummary(flow) ||
        "Every test in " + flowName(flow) + ", on the pipeline.",
    );

    // The facts, one by one.
    var list = dom.confirmFacts;
    list.replaceChildren();

    // Tests.
    var tests = numberOf(flow.testCount);
    confirmFact(
      list,
      "Tests",
      flow.testCount === null || flow.testCount === undefined
        ? flow.runner === "vitest"
          ? "the unit tests, no browser"
          : flow.runner === "k6"
            ? "a k6 load test on a fresh bank on the runner, no browser"
            : "unknown until it runs"
        : countLabel(tests, "test", "tests"),
      null,
      "run-confirm-tests",
    );

    // Where.
    var entry = currentEnvironment();
    var target = dom.targetUrl.value.trim();
    confirmFact(
      list,
      "Where",
      target
        ? target
        : entry
          ? firstString(entry.label, entry.name)
          : "the pipeline's own build",
      null,
      "run-confirm-where",
    );

    // Browser: only for a flow that opens one; a k6 load test and the unit
    // tests use none, and the Python suite always runs its own Chromium.
    if (flow.runner === "pytest") {
      confirmFact(
        list,
        "Browser",
        "Chromium (the Python suite's own)",
        null,
        "run-confirm-browser",
      );
    } else if (flow.runner !== "k6" && flow.runner !== "vitest") {
      confirmFact(
        list,
        "Browser",
        capitalize(dom.browser.value || "chromium"),
        null,
        "run-confirm-browser",
      );
    }

    // Machines: the shards asked for, up to what the flow allows.
    var shardChoice = dom.shards.value ? Number(dom.shards.value) : 0;
    var shardCap = Math.max(1, Math.min(numberOf(flow.maxShards) || 1, 8));
    var shards = shardChoice ? Math.min(shardChoice, shardCap) : shardCap;
    confirmFact(
      list,
      "Machines",
      shards === 1
        ? "1 (this flow does not split)"
        : shardChoice
          ? String(shards)
          : shards + " (auto)",
      null,
      "run-confirm-shards",
    );

    // How long: last time, or an estimate.
    var estimate = estimateFor(flow, shards);
    confirmFact(
      list,
      "Takes",
      roughDuration(estimate.seconds) +
        (estimate.basis === "last time"
          ? " (last time: " + clockText(estimate.seconds) + ")"
          : " (estimate)"),
      null,
      "run-confirm-estimate",
    );

    // The reason so far, and a line on where the run happens.
    dom.confirmReason.value = dom.reason.value;
    setText(
      dom.confirmNote,
      "The run happens on GitHub Actions, under this runner's own account. " +
        "You can watch it here as it goes, and closing this page does not stop it.",
    );

    // Open it, with Start focused.
    dom.confirm.showModal();
    dom.confirmStart.focus();
  }

  // Close the dialog.
  function closeConfirm() {
    state.confirm = null;
    if (dom.confirm && dom.confirm.open) dom.confirm.close();
  }

  // Start from the dialog: keep its reason, close it, start, then clear the
  // reason.
  function onConfirmStart() {
    var pending = state.confirm;
    if (!pending) return;

    // The reason typed here is the reason the run carries.
    dom.reason.value = dom.confirmReason.value.replace(/\s+/g, " ").trim();
    updateReasonCount();

    closeConfirm();
    startRun(pending.flowId, pending.origin);

    // A reason describes one run. startRun has already read it, so the next
    // run starts with an empty box rather than inheriting this one.
    dom.reason.value = "";
    dom.confirmReason.value = "";
    updateReasonCount();
  }

  // Start a run: check the flow and options, send it, then open its page (or
  // say GitHub is still creating it).
  function startRun(flowId, origin) {
    if (state.starting) return;

    // Where to report, and the flow.
    var statusNode = statusFor(origin);
    var flow = findFlow(flowId);

    // Gone from the catalog: say so.
    if (!flow) {
      setStatus(
        statusNode,
        "That flow is no longer in the catalog. Refresh the catalog.",
        "bad",
      );
      return;
    }

    // Read the options; a bad URL sends the user back to the Run tab.
    var options;
    try {
      options = readOptions();
    } catch (error) {
      // The offending field lives on the Run tab, so go there rather than
      // reporting a problem next to a control that cannot show it.
      setTab("run");
      setStatus(dom.runStatus, error.message, "bad");
      dom.targetUrl.focus();
      return;
    }

    // Lock the Run buttons, and save the options.
    state.starting = flowId;
    paintRunButtons();
    persistOptions();
    setStatus(statusNode, "Starting " + flowLabel(flow) + "…");

    // The request, and the page's current session epoch.
    var body = Object.assign({ flowId: flowId }, options);
    var epoch = state.epoch;

    // Send it.
    api("/api/runs", { method: "POST", body: body })
      .then(function (payload) {
        // Signed out or switched since: drop the answer.
        if (stale(epoch)) return null;

        // The run, the options the server used, and any changes it made.
        var run = payload && payload.run ? payload.run : null;
        var resolved = payload && payload.options ? payload.options : null;
        var name = flowLabel(flow);
        var summary = optionSummary(resolved);
        var corrected = applyResolvedOptions(resolved);

        // The only moment the requester is on the wire: GitHub does not return
        // dispatch inputs with run metadata, so if this is not kept now the
        // History row can never say who started the run.
        if (run && resolved) {
          rememberAttribution(runIdOf(run), resolved.attributedReason);
        }

        // A known run: put it first in the history, and open its page.
        if (run) {
          // Show it immediately rather than waiting for the next poll: the
          // operator pressed a button and deserves to see the result of it.
          state.runs = [run].concat(
            state.runs.filter(function (existing) {
              return runIdOf(existing) !== runIdOf(run);
            }),
          );
          renderHistory();

          // Straight to the run page, where the run can be watched. The
          // message lands there too, with what the server resolved, and the
          // "Starting…" line it replaces comes off the tab it was pressed on.
          setStatus(statusNode, "");
          openRunView(runIdOf(run));
          setStatus(
            dom.runViewStatus,
            ["Started " + name + ".", summary, corrected]
              .filter(Boolean)
              .join(" "),
            "ok",
          );
          // Cleared when the run finishes: by then the verdict says more.
          state.startNotice = runIdOf(run);
        } else {
          // Not found yet: wait for it to appear.
          state.awaitingRunSince = Date.now();
          setStatus(
            statusNode,
            [
              "Started " +
                name +
                ". GitHub is still creating the run; it appears on History in a moment.",
              summary,
              corrected,
            ]
              .filter(Boolean)
              .join(" "),
            "ok",
            payload && payload.workflowUrl,
            "Open the workflow",
          );
        }

        // Refresh the lists.
        return refreshRunViews();
      })
      .catch(function (error) {
        // A lost session goes back to sign-in; other errors are shown.
        if (isSessionLoss(error)) {
          handleSessionLoss();
          return;
        }
        if (stale(epoch)) return;

        setStatus(statusNode, error.message, "bad");
      })
      .then(function () {
        if (stale(epoch)) return;

        // Either way, unlock the buttons.
        state.starting = null;
        paintRunButtons();
        schedulePolling();
      });
  }

  // Only the views already loaded are refreshed: starting or cancelling a run is
  // no reason to fetch a tab this person has not opened.
  function refreshRunViews() {
    var work = [];

    // Refresh the history and the dashboard, if they are loaded.
    if (state.loaded.history) work.push(loadRuns({ quiet: true }));
    if (state.loaded.dashboard) work.push(loadDashboard({ quiet: true }));

    return Promise.all(work);
  }

  // ────────────────────────────── dashboard ──────────────────────────────

  function renderDashboard() {
    // The dashboard's stats and flow counts.
    var payload = state.dashboard;
    var stats = payload ? payload.stats : null;
    var flows = payload ? payload.flows : null;

    // A 200 carrying a diagnosis is not data. getStats() answers with zeros and
    // an explanation in stats.error whenever it cannot read the run list - no
    // token, an unpushed workflow, a renamed repo, a rate limit - and rendering
    // those zeros made an outage indistinguishable from a runner nobody had
    // ever used: "0 runs, 0%, nothing running, no runs yet". The counters say
    // "—" instead, and the cause is shown above them.
    var statsError = firstString(stats && stats.error);

    // Over how many runs.
    setText(
      dom.dashboardWindow,
      stats && !statsError
        ? "last " + countLabel(Number(stats.total) || 0, "run", "runs")
        : "—",
    );

    // No stats: say so; otherwise fill the tiles.
    if (statsError) {
      renderStatsUnavailable();
    } else if (stats) {
      // Counts by conclusion, the pass rate, and what is running.
      var byConclusion = plainObject(stats.byConclusion);
      var concluded = sumCounts(byConclusion);
      var successes = Number(byConclusion.success) || 0;
      var rate = Number(stats.successRate);
      var active = Number(stats.active) || 0;

      // Runs, and when the last one started.
      setText(dom.tileTotal, String(Number(stats.total) || 0));
      setText(
        dom.tileTotalNote,
        stats.lastRun
          ? "last " + (relativeTime(runStartedAt(stats.lastRun)) || "unknown")
          : "no runs yet",
      );

      // The server sends an integer percent over finished runs only, so this
      // is a clamp against a surprise rather than a conversion.
      setText(
        dom.tileSuccess,
        Number.isFinite(rate)
          ? Math.max(0, Math.min(100, Math.round(rate))) + "%"
          : "—",
      );
      setText(
        dom.tileSuccessNote,
        concluded
          ? successes + " of " + concluded + " finished runs"
          : "no finished runs yet",
      );

      // Running now.
      setText(dom.tileActive, String(active));
      setText(
        dom.tileActiveNote,
        active ? "follow them on History" : "nothing running",
      );

      // The counts by conclusion and by status.
      renderCounts(dom.byConclusion, byConclusion);
      renderCounts(dom.byStatus, plainObject(stats.byStatus));

      // The newest run, and the latest five.
      setText(
        dom.lastRun,
        stats.lastRun
          ? "newest " + (relativeTime(runStartedAt(stats.lastRun)) || "unknown")
          : "—",
      );
      renderRecentRuns(Array.isArray(stats.recent) ? stats.recent : []);
    }

    // How many flows, of each kind.
    if (flows) {
      setText(dom.tileFlows, String(Number(flows.total) || 0));
      setText(dom.tileFlowsNote, kindSummary(plainObject(flows.byKind)));
    }

    // The quick runs, and the tab badge.
    renderQuickRuns();
    updateTabCounts();
  }

  // Every tile the run statistics feed, set to "not known" rather than to zero.
  // A dash is a smaller claim than a number, and the only claim we can make
  // when the run list could not be read.
  function renderStatsUnavailable() {
    // Every tile blank, and why.
    setText(dom.tileTotal, "—");
    setText(dom.tileTotalNote, "run history unavailable");
    setText(dom.tileSuccess, "—");
    setText(dom.tileSuccessNote, "nothing to rate");
    setText(dom.tileActive, "—");
    setText(dom.tileActiveNote, "unknown");
    setText(dom.lastRun, "—");

    // No counts.
    renderCounts(dom.byConclusion, {});
    renderCounts(dom.byStatus, {});

    // And a line in place of the recent runs.
    if (dom.recentRuns) {
      dom.recentRuns.replaceChildren(
        el(
          "li",
          "empty",
          "Run history could not be read, so there is nothing to show here. " +
            "The reason is above.",
        ),
      );
    }
  }

  // An object, or {}.
  function plainObject(value) {
    return value && typeof value === "object" && !Array.isArray(value)
      ? value
      : {};
  }

  // The total of a set of counts.
  function sumCounts(counts) {
    return Object.keys(counts).reduce(function (total, key) {
      var value = Number(counts[key]);
      return total + (Number.isFinite(value) ? value : 0);
    }, 0);
  }

  // Flows by kind, in words: suites, pages, checks, then any other kind.
  function kindSummary(byKind) {
    var parts = [];
    var seen = Object.create(null);

    KINDS.forEach(function (group) {
      var count = Number(byKind[group.kind]);
      if (!Number.isFinite(count) || count <= 0) return;

      seen[group.kind] = true;
      parts.push(count + " " + group.label.toLowerCase());
    });

    // A catalog that grows a new kind still gets counted, under its raw name.
    Object.keys(byKind).forEach(function (kind) {
      var count = Number(byKind[kind]);
      if (seen[kind] || !Number.isFinite(count) || count <= 0) return;

      parts.push(count + " " + kind);
    });

    return parts.length ? parts.join(" · ") : "catalog not loaded";
  }

  // The colour for a conclusion or a status.
  function toneForCountKey(key) {
    if (key === "success") return "ok";
    if (key === "cancelled" || key === "skipped" || key === "neutral") {
      return "warn";
    }
    if (key === "queued" || key === "in_progress" || key === "waiting") {
      return "run";
    }
    if (key === "completed") return "info";

    return "bad";
  }

  // A chip per count, biggest first.
  function renderCounts(node, counts) {
    if (!node) return;

    var keys = Object.keys(counts).sort(function (a, b) {
      var byCount = (Number(counts[b]) || 0) - (Number(counts[a]) || 0);
      return byCount !== 0 ? byCount : a.localeCompare(b);
    });

    if (!keys.length) {
      node.replaceChildren(el("span", "chip", "no data"));
      return;
    }

    var fragment = document.createDocumentFragment();

    keys.forEach(function (key) {
      var chip = el("span", "chip tone-" + toneForCountKey(key));
      chip.dataset.testid = "count-chip";
      chip.dataset.key = key;
      chip.appendChild(el("span", "chip-key", conclusionLabel(key) || key));
      chip.appendChild(el("span", "chip-num", String(counts[key])));
      fragment.appendChild(chip);
    });

    node.replaceChildren(fragment);
  }

  // The latest five runs, each with its state, Cancel while running, and View.
  function renderRecentRuns(recent) {
    if (!dom.recentRuns) return;

    if (!recent.length) {
      dom.recentRuns.replaceChildren(
        el("li", "empty", "No runs yet. Start one above."),
      );
      return;
    }

    var fragment = document.createDocumentFragment();

    // One item per run.
    recent.slice(0, 5).forEach(function (run) {
      var tone = toneForRun(run);
      var item = el("li", "run is-" + tone);
      item.dataset.testid = "recent-run";
      item.dataset.runId = runIdOf(run);

      // Its light, its name, and its state.
      var top = el("div", "run-top");
      top.appendChild(el("span", "led is-" + tone));
      top.appendChild(el("span", "run-flow", runDisplayName(run)));

      var status = runStatusOf(run) || "unknown";
      var conclusion = runConclusionOf(run);
      var stateNode = el(
        "span",
        "run-state",
        conclusion ? status + " · " + conclusionLabel(conclusion) : status,
      );
      stateNode.dataset.testid = "recent-run-state";
      top.appendChild(stateNode);

      // Cancel belongs where the run was started from, not one tab away. Same
      // handler, same state.cancelling map and same request as the History
      // button, so a run stopped from either place reads the same in both.
      //
      // It sits in .run-top rather than .run-facts: .run-flow is flex:1 there,
      // so the button lands right-aligned with no new CSS, and .run-facts is a
      // mono baseline row a button would sit badly in.
      var id = runIdOf(run);

      // Cancel, while it is still going.
      if (isActiveRun(run)) {
        var busy = Boolean(state.cancelling[id]);
        var cancel = el(
          "button",
          "btn btn-tiny btn-danger",
          busy ? "Cancelling…" : "Cancel",
        );
        cancel.type = "button";
        // Not "run-cancel": every other node here is prefixed recent-run-, and
        // it keeps [data-testid="run-cancel"] a single match for a selector.
        cancel.dataset.testid = "recent-run-cancel";
        cancel.dataset.runId = id;
        cancel.disabled = busy;
        cancel.setAttribute(
          "aria-label",
          (busy ? "Cancelling " : "Cancel ") + runLabel(run, id),
        );
        top.appendChild(cancel);
      }

      // View.
      var view = el("button", "btn btn-tiny", "View");
      view.type = "button";
      view.dataset.testid = "recent-run-view";
      view.dataset.runId = id;
      view.setAttribute("aria-label", "View " + runLabel(run, id));
      top.appendChild(view);

      // Its top line.
      item.appendChild(top);

      // Its facts: number, when, how long, who asked, why, and a link to
      // GitHub.
      var facts = el("div", "run-facts");
      var number = runNumberOf(run);
      if (number) facts.appendChild(el("span", null, "#" + number));

      var started = runStartedAt(run);
      var when = relativeTime(started);
      if (when) {
        var whenNode = el("span", null, when);
        whenNode.dataset.testid = "recent-run-when";
        whenNode.title = absoluteTime(started);
        facts.appendChild(whenNode);
      }

      facts.appendChild(el("span", null, durationText(run)));

      // Who asked, with where that came from as its tooltip.
      var requester = runRequesterOf(run);
      var by = el("span", null, "by " + (requester || "unknown"));
      by.dataset.testid = "recent-run-by";
      by.title = requesterTitle(run);
      facts.appendChild(by);

      // The reason is why the run exists, so it belongs on the row rather than
      // only inside the string the requester was parsed out of.
      var note = runReasonNoteOf(run);
      if (note) {
        var why = el("span", "run-reason", "“" + note + "”");
        why.dataset.testid = "recent-run-reason";
        why.title = note;
        facts.appendChild(why);
      }

      // Its GitHub page.
      var href = runUrl(run);
      if (href) facts.appendChild(link(href, "open ↗"));

      item.appendChild(facts);
      fragment.appendChild(item);
    });

    // Put them in.
    dom.recentRuns.replaceChildren(fragment);
  }

  // What the Quick run panel shows when it has no suites to offer. It must
  // always be terminal: an error with a retry beside it, or a plain statement
  // that the catalog holds no curated suites. "Loading the catalog…" is only
  // honest while a request is genuinely out — the Dashboard fetches the catalog
  // quietly, and a quiet failure used to leave that sentence on screen for
  // ever, with no error and no way to ask again.
  function quickRunsPlaceholder() {
    // The flow list failed: the reason, and a Retry button.
    if (state.flowsError) {
      var fault = el("div", "quick-fault");
      var problem = el("p", "inline-error", state.flowsError);
      problem.dataset.testid = "quick-error";
      fault.appendChild(problem);

      var retry = el("button", "btn btn-tiny", "Retry");
      retry.type = "button";
      retry.dataset.testid = "quick-retry";
      fault.appendChild(retry);

      return fault;
    }

    // Otherwise none yet, or still loading.
    return el(
      "p",
      "empty",
      state.loaded.flows
        ? "No curated suites in the catalog. Use the Run tab."
        : "Loading the catalog…",
    );
  }

  // The curated bundles, so the common case — "run the suite" — is one click.
  function quickFlows() {
    return state.flows.filter(function (flow) {
      return flow.kind === "group" || /^group-/.test(String(flow.id));
    });
  }

  // The dashboard's quick runs: a card per suite, or a placeholder.
  function renderQuickRuns() {
    if (!dom.quickRuns) return;

    var flows = quickFlows();

    if (!flows.length) {
      dom.quickRuns.replaceChildren(quickRunsPlaceholder());
      return;
    }

    // The same cards and headings as the Run tab's Suites level: one look for
    // one thing.
    dom.quickRuns.replaceChildren(
      suiteSections(flows, { prefix: "quick", runTestid: "quick-run" }),
    );
  }

  // ─────────────────────────────── history ───────────────────────────────

  function filteredRuns() {
    // The outcome filter, and the search words.
    var filter = state.historyFilter;
    var needle = state.historySearch.trim().toLowerCase();

    // The runs that pass both.
    return state.runs.filter(function (run) {
      if (!runIdOf(run)) return false;

      // The outcome, or "still going".
      if (filter) {
        var outcome = outcomeOf(run);
        var active = outcome === "running" || outcome === "queued";

        if (filter === "active" ? !active : outcome !== filter) return false;
      }

      if (!needle) return true;

      // Everything the search reads.
      var haystack = [
        runTitleOf(run),
        runDisplayName(run),
        runFlowIdOf(run),
        runRequesterOf(run),
        runReasonNoteOf(run),
        "#" + runNumberOf(run),
      ]
        .join(" ")
        .toLowerCase();

      return needle.split(/\s+/).every(function (word) {
        return haystack.indexOf(word) !== -1;
      });
    });
  }

  // The history table: the count, a line when there is nothing to show, then
  // the rows.
  function renderHistory() {
    if (!dom.historyBody) return;

    // The runs to show, by id.
    var runs = filteredRuns();
    var ids = runs.map(runIdOf);

    // How many, and of how many.
    setText(
      dom.historyCount,
      state.historyFilter
        ? runs.length + " of " + state.runs.length + " runs"
        : countLabel(state.runs.length, "run", "runs"),
    );

    // None at all, still loading, or none matching.
    var empty = "";
    if (!state.runs.length) {
      empty = state.loaded.history
        ? "No runs yet. Start one from the Run tab."
        : "Loading runs…";
    } else if (!runs.length) {
      empty = "No run matches that filter.";
    }
    setText(dom.historyEmpty, empty);
    show(dom.historyEmpty, Boolean(empty));

    // The same rows in the same order: update them in place, so nothing jumps
    // or loses focus; otherwise rebuild.
    if (sameRowOrder(ids)) {
      // Same runs in the same order: update the cells and move no nodes, which
      // is what keeps an open log panel scrolled and focused where it was.
      runs.forEach(function (run) {
        var bundle = rows[runIdOf(run)];
        if (!bundle) return;

        updateHistoryRow(bundle, run);
        paintLogRow(bundle, run);
      });
    } else {
      rebuildHistoryRows(runs);
    }

    // Forget the rows and logs of runs that are gone.
    pruneRunState(ids);
    updateTabCounts();
  }

  // Are the rows on the page the same runs, in the same order?
  function sameRowOrder(ids) {
    var current = [];

    dom.historyBody
      .querySelectorAll('tr[data-testid="history-row"]')
      .forEach(function (node) {
        current.push(node.dataset.runId);
      });

    if (current.length !== ids.length) return false;

    return current.every(function (id, index) {
      return id === ids[index] && Boolean(rows[id]);
    });
  }

  // Build the rows again, reusing the ones that exist.
  function rebuildHistoryRows(runs) {
    var fragment = document.createDocumentFragment();

    runs.forEach(function (run) {
      var id = runIdOf(run);
      var bundle = rows[id] || (rows[id] = buildHistoryRow(id));

      updateHistoryRow(bundle, run);
      paintLogRow(bundle, run);
      fragment.appendChild(bundle.row);
      fragment.appendChild(bundle.logRow);
    });

    dom.historyBody.replaceChildren(fragment);
  }

  // Runs fall off the end of the 50-run page. Their cached rows, log text and
  // in-flight flags go with them, so none of this grows without bound.
  function pruneRunState(ids) {
    // The runs still listed.
    var live = Object.create(null);
    ids.forEach(function (id) {
      live[id] = true;
    });

    Object.keys(rows).forEach(function (id) {
      if (!live[id]) delete rows[id];
    });
    Object.keys(state.logs).forEach(function (id) {
      if (!live[id]) delete state.logs[id];
    });
  }

  // One run's row (number, title, status, outcome, who, when, how long, and its
  // buttons), plus a hidden row for its logs.
  function buildHistoryRow(id) {
    var bundle = { logVersion: -1, numberKey: "" };

    bundle.row = el("tr", "run-row");
    bundle.row.dataset.testid = "history-row";
    bundle.row.dataset.runId = id;

    // The run number.
    var numberCell = el("td", "col-number");
    bundle.number = el("span", "mono");
    bundle.number.dataset.testid = "history-number";
    numberCell.appendChild(bundle.number);

    // The title, then the flow id and the reason under it.
    var titleCell = el("td", "col-title");
    bundle.title = el("span", "run-title");
    bundle.title.dataset.testid = "history-title";
    titleCell.appendChild(bundle.title);

    // The flow's id under its name: what a person copies into the command
    // line, and the one string that reads the same after the flow is renamed.
    bundle.flowId = el("span", "run-id");
    bundle.flowId.dataset.testid = "history-flow-id";
    titleCell.appendChild(bundle.flowId);

    // The free-text half of the run's reason, on its own line under the
    // title: the requester goes in "Started by", and this is the rest of the
    // sentence that requester wrote.
    bundle.reason = el("span", "run-reason");
    bundle.reason.dataset.testid = "history-reason";
    bundle.reason.setAttribute("hidden", "");
    titleCell.appendChild(bundle.reason);

    // The status, with its light.
    var statusCell = el("td", "col-status");
    bundle.led = el("span", "led");
    bundle.status = el("span", null);
    bundle.status.dataset.testid = "history-status-value";
    statusCell.appendChild(bundle.led);
    statusCell.appendChild(bundle.status);

    // The outcome.
    var outcomeCell = el("td", "col-outcome");
    bundle.outcome = el("span", null);
    bundle.outcome.dataset.testid = "history-conclusion";
    outcomeCell.appendChild(bundle.outcome);

    // Who asked.
    var actorCell = el("td", "col-actor");
    bundle.actor = el("span", null);
    bundle.actor.dataset.testid = "history-actor";
    actorCell.appendChild(bundle.actor);

    // When it started.
    var startedCell = el("td", "col-started");
    bundle.started = el("span", null);
    bundle.started.dataset.testid = "history-started";
    startedCell.appendChild(bundle.started);

    // How long it took.
    var durationCell = el("td", "col-duration");
    bundle.duration = el("span", "mono");
    bundle.duration.dataset.testid = "history-duration";
    durationCell.appendChild(bundle.duration);

    // View, Run again, Cancel and Logs.
    var actionsCell = el("td", "col-actions");
    var actions = el("div", "row-actions");

    bundle.view = el("button", "btn btn-tiny", "View");
    bundle.view.type = "button";
    bundle.view.dataset.testid = "run-view";
    bundle.view.dataset.runId = id;

    bundle.rerun = el("button", "btn btn-tiny", "Run again");
    bundle.rerun.type = "button";
    bundle.rerun.dataset.testid = "run-rerun";
    bundle.rerun.dataset.runId = id;

    bundle.cancel = el("button", "btn btn-tiny btn-danger", "Cancel");
    bundle.cancel.type = "button";
    bundle.cancel.dataset.testid = "run-cancel";
    bundle.cancel.dataset.runId = id;

    bundle.logs = el("button", "btn btn-tiny", "Logs");
    bundle.logs.type = "button";
    bundle.logs.dataset.testid = "run-logs";
    bundle.logs.dataset.runId = id;
    bundle.logs.setAttribute("aria-expanded", "false");
    bundle.logs.setAttribute("aria-controls", "logs-" + id);

    actions.appendChild(bundle.view);
    actions.appendChild(bundle.rerun);
    actions.appendChild(bundle.cancel);
    actions.appendChild(bundle.logs);
    actionsCell.appendChild(actions);

    // Put the cells in the row.
    [
      numberCell,
      titleCell,
      statusCell,
      outcomeCell,
      actorCell,
      startedCell,
      durationCell,
      actionsCell,
    ].forEach(function (cell) {
      bundle.row.appendChild(cell);
    });

    // The logs row under it, hidden until opened.
    bundle.logRow = el("tr", "log-row");
    bundle.logRow.dataset.testid = "log-row";
    bundle.logRow.dataset.runId = id;
    bundle.logRow.setAttribute("hidden", "");

    var logCell = el("td", "col-logs");
    logCell.colSpan = 8;
    bundle.logBox = el("div", "logs");
    bundle.logBox.id = "logs-" + id;
    bundle.logBox.dataset.testid = "logs";
    logCell.appendChild(bundle.logBox);
    bundle.logRow.appendChild(logCell);

    return bundle;
  }

  // Fill a row from a run, changing only what changed.
  function updateHistoryRow(bundle, run) {
    var id = runIdOf(run);
    var tone = toneForRun(run);
    var number = runNumberOf(run);
    var href = runUrl(run);
    var label = number ? "#" + number : "run " + id;

    // Its colour, status and outcome, for the CSS and the tests.
    bundle.row.className = "run-row is-" + tone;
    bundle.row.dataset.runStatus = runStatusOf(run) || "unknown";
    bundle.row.dataset.outcome = outcomeOf(run);

    // Rewritten only when it changes: replacing the anchor on every poll would
    // take focus off it mid-click.
    var numberKey = label + "|" + href;
    if (bundle.numberKey !== numberKey) {
      bundle.numberKey = numberKey;
      bundle.number.replaceChildren(
        href ? link(href, label + " ↗") : document.createTextNode(label),
      );
    }

    // The title.
    var title = runDisplayName(run);
    setText(bundle.title, title);
    bundle.title.title = runTitleOf(run);

    // The flow id, when it differs from the title.
    var flowId = runFlowIdOf(run);
    setText(bundle.flowId, flowId);
    show(bundle.flowId, Boolean(flowId) && flowId !== title);

    // The reason.
    var note = runReasonNoteOf(run);
    setText(bundle.reason, note ? "“" + note + "”" : "");
    bundle.reason.title = note;
    show(bundle.reason, Boolean(note));

    // The status.
    bundle.led.className = "led is-" + tone;
    setText(bundle.status, (runStatusOf(run) || "unknown").replace("_", " "));

    // The verdict, as a pill. Rebuilt only when it changes, for the same
    // reason as the number above.
    var outcomeKey =
      outcomeOf(run) + "|" + (run && run.outcomePrecise === true ? 1 : 0);
    if (bundle.outcomeKey !== outcomeKey) {
      bundle.outcomeKey = outcomeKey;
      bundle.outcome.replaceChildren(outcomePill(run, true));
    }

    // "unknown" is a real answer here, and the honest one: the token owner
    // GitHub reports is not the requester, so it is not shown as one. The
    // tooltip says where the requester would have come from.
    var requester = runRequesterOf(run);
    setText(bundle.actor, requester || "unknown");
    bundle.actor.classList.toggle("is-unknown", !requester);
    bundle.actor.title = requesterTitle(run);

    // When it started.
    var started = runStartedAt(run);
    setText(bundle.started, relativeTime(started) || "—");
    bundle.started.title = absoluteTime(started);

    // How long.
    setText(bundle.duration, durationText(run));

    bundle.view.setAttribute("aria-label", "View " + label);

    // Run again needs the flow to still exist in the catalog.
    var again = Boolean(runFlowOf(run));
    bundle.rerun.disabled = !again || Boolean(state.starting);
    bundle.rerun.title = again
      ? "Start the same flow again"
      : "This flow is no longer in the catalog";
    bundle.rerun.setAttribute("aria-label", "Run " + title + " again");

    // Cancel exists only while there is something to cancel. The server
    // answers 409 for a finished run, and a button whose only outcome is an
    // error is worse than no button.
    var busy = Boolean(state.cancelling[id]);
    show(bundle.cancel, isActiveRun(run));
    bundle.cancel.disabled = busy;
    bundle.cancel.textContent = busy ? "Cancelling…" : "Cancel";
    bundle.cancel.setAttribute(
      "aria-label",
      (busy ? "Cancelling " : "Cancel ") + label,
    );
    bundle.logs.setAttribute("aria-label", "Console output for " + label);
  }

  // A run's log state, made on first use.
  function logEntry(runId) {
    if (!state.logs[runId]) {
      state.logs[runId] = {
        open: false,
        loading: false,
        fetched: false,
        error: "",
        payload: null,
        version: 0,
        // Which job's console output is on screen. One at a time: a sharded
        // regression run is Plan plus up to eight shards plus Report, and
        // rendering all of them at once put hundreds of kilobytes of text on
        // the page and buried whichever one the reader actually wanted.
        // Empty means "not chosen yet" - pickDefaultJob decides on first paint.
        selectedJob: "",
      };
    }

    return state.logs[runId];
  }

  // Show or hide a run's logs row, redrawing it only when its content changed.
  function paintLogRow(bundle, run) {
    var id = runIdOf(run);
    var entry = state.logs[id];
    var open = Boolean(entry && entry.open);

    show(bundle.logRow, open);
    bundle.logs.setAttribute("aria-expanded", open ? "true" : "false");
    bundle.logs.textContent = open ? "Hide logs" : "Logs";

    // Closed: empty it.
    if (!open) {
      // Emptied rather than left hidden: a sharded run's logs are hundreds of
      // kilobytes of text, and a closed panel has no business holding them.
      if (bundle.logVersion !== -1) {
        bundle.logBox.replaceChildren();
        bundle.logVersion = -1;
      }
      return;
    }

    // Nothing new to show: leave every node alone, which is what keeps a
    // half-scrolled <pre> where the reader left it.
    if (bundle.logVersion === entry.version) return;

    // Draw it, scrolled to the end.
    bundle.logVersion = entry.version;
    bundle.logBox.replaceChildren(logsView(entry, run));

    // The end of a test log is the part worth reading — the failing assertion
    // and the summary. Start there rather than at "npm ci".
    bundle.logBox
      .querySelectorAll('[data-testid="log-output"]')
      .forEach(function (node) {
        node.scrollTop = node.scrollHeight;
      });
  }

  // Is any job still running?
  function hasRunningJob(payload) {
    var jobs = payload && Array.isArray(payload.jobs) ? payload.jobs : [];

    return jobs.some(function (job) {
      return firstString(job && job.status).toLowerCase() !== "completed";
    });
  }

  // A run's logs: Refresh while it runs, then an error, or the job picker and
  // the chosen job's output.
  function logsView(entry, run) {
    var fragment = document.createDocumentFragment();
    var id = runIdOf(run);
    // A finished run's logs cannot change, so the refresh is only offered
    // while something is still producing output — or after a failed attempt.
    var refreshable =
      isActiveRun(run) || hasRunningJob(entry.payload) || Boolean(entry.error);

    // The tools line: Refresh, and what is loading.
    if (refreshable || entry.loading) {
      var tools = el("div", "log-tools");

      if (refreshable) {
        var refresh = el(
          "button",
          "btn btn-tiny",
          entry.error ? "Try again" : "Refresh logs",
        );
        refresh.type = "button";
        refresh.dataset.testid = "log-refresh";
        refresh.dataset.runId = id;
        refresh.disabled = Boolean(entry.loading);
        tools.appendChild(refresh);
      }

      if (entry.loading) {
        tools.appendChild(
          el(
            "span",
            "log-note",
            entry.payload ? "Refreshing…" : "Fetching logs…",
          ),
        );
      }

      fragment.appendChild(tools);
    }

    // An error.
    if (entry.error) {
      var problem = el("p", "inline-error", entry.error);
      problem.dataset.testid = "logs-error";
      fragment.appendChild(problem);
      return fragment;
    }

    // Nothing loaded yet.
    if (!entry.payload) {
      if (!entry.loading) {
        fragment.appendChild(el("p", "empty", "No logs loaded."));
      }
      return fragment;
    }

    // No jobs yet.
    var jobs = Array.isArray(entry.payload.jobs) ? entry.payload.jobs : [];

    if (!jobs.length) {
      fragment.appendChild(
        el("p", "empty", "This run has no jobs yet. Try again in a moment."),
      );
      return fragment;
    }

    // A run's jobs are a list to choose from, not a document to scroll. The
    // picker carries each job's own status, so the failing one is visible
    // without opening it.
    var selected = resolveSelectedJob(entry, jobs);

    // A picker, when there is more than one job.
    if (jobs.length > 1) {
      fragment.appendChild(jobPicker(jobs, selected, id));
    }

    // The chosen job's output.
    var chosen = jobs.filter(function (job) {
      return jobKey(job) === selected;
    })[0];

    fragment.appendChild(jobBlock(chosen || jobs[0], jobs.length > 1));

    return fragment;
  }

  // A job's identity for selection purposes. GitHub gives every job a numeric
  // id; the name is the fallback for a payload that somehow lacks one, and two
  // shards of the same matrix job differ by name too ("... (3/8)").
  function jobKey(job) {
    return firstString(job && job.id, job && job.name);
  }

  // The one worth reading first: the earliest job that failed, because that is
  // what the reader came for. Nothing failed, so the last one - the tail of a
  // green run is its summary. A previously chosen job wins over both, so a
  // five-second poll does not move the panel out from under someone.
  function pickDefaultJob(jobs) {
    var failed = jobs.filter(function (job) {
      var conclusion = firstString(job && job.conclusion).toLowerCase();
      return conclusion && conclusion !== "success" && conclusion !== "skipped";
    })[0];

    // The first one that failed, or the last one.
    return jobKey(failed || jobs[jobs.length - 1]);
  }

  // The job to show: the one picked before if it is still there, otherwise the
  // default.
  function resolveSelectedJob(entry, jobs) {
    var still = jobs.some(function (job) {
      return jobKey(job) === entry.selectedJob;
    });

    // Re-resolved rather than trusted: a run that gains its Report job between
    // polls, or loses a job from a re-fetch, would otherwise leave the panel
    // pointing at nothing and render blank.
    if (!still) entry.selectedJob = pickDefaultJob(jobs);

    return entry.selectedJob;
  }

  // The job picker: a tab per job, with its light, the shown one marked.
  function jobPicker(jobs, selected, runId) {
    var strip = el("div", "job-picker");
    strip.dataset.testid = "log-job-picker";
    strip.setAttribute("role", "tablist");
    strip.setAttribute("aria-label", "Jobs in this run");

    // One tab per job.
    jobs.forEach(function (job) {
      var key = jobKey(job);
      var tone = toneForJob(job);
      var active = key === selected;

      // The tab.
      var tab = el("button", "job-tab is-" + tone);
      tab.type = "button";
      tab.dataset.testid = "log-job-tab";
      tab.dataset.runId = runId;
      tab.dataset.jobKey = key;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", active ? "true" : "false");
      if (active) tab.classList.add("is-active");

      // Its light and name.
      tab.appendChild(el("span", "led is-" + tone));
      tab.appendChild(el("span", null, firstString(job && job.name) || "job"));

      strip.appendChild(tab);
    });

    return strip;
  }

  // Show another job's output.
  function selectJob(runId, jobKeyValue) {
    var entry = state.logs[runId];
    if (!entry || entry.selectedJob === jobKeyValue) return;

    entry.selectedJob = jobKeyValue;
    // Bumped so paintLogRow's "nothing changed" short-circuit does not skip the
    // repaint - the payload is identical, only the choice moved.
    entry.version += 1;
    repaintLogs(runId);
  }

  // The colour for a job: running, passed, no verdict, skipped or failed.
  function toneForJob(job) {
    var status = firstString(job && job.status).toLowerCase();
    var conclusion = firstString(job && job.conclusion).toLowerCase();

    // Same rule as toneForRun: amber means "still going", so a cancelled job is
    // red and a skipped one is grey.
    if (status !== "completed") return "run";
    if (conclusion === "success") return "ok";
    if (!conclusion) return "warn";
    if (conclusion === "skipped") return "mute";

    return "bad";
  }

  // `picked` says a picker is already showing this job's name and status above,
  // so the block's own header would say it twice. The truncated flag and the
  // note still belong to the block either way.
  function jobBlock(job, picked) {
    // One job's output: a heading (unless the picker names it), a truncated
    // flag, any note, then the text.
    var tone = toneForJob(job);
    var name = firstString(job && job.name) || "job";
    var block = el("div", "job is-" + tone);
    block.dataset.testid = "log-job";

    // The heading: light, name and state.
    var head = el("div", "job-head");
    if (!picked) head.appendChild(el("span", "led is-" + tone));

    var nameNode = el("span", "job-name", name);
    nameNode.dataset.testid = "log-job-name";
    if (!picked) head.appendChild(nameNode);

    var status = firstString(job && job.status) || "unknown";
    var conclusion = firstString(job && job.conclusion);
    var stateNode = el(
      "span",
      "job-state",
      conclusion ? status + " · " + conclusion : status,
    );
    stateNode.dataset.testid = "log-job-state";
    if (!picked) head.appendChild(stateNode);

    // Shown because it is true, not hidden because it is inconvenient: someone
    // hunting a failure has to know the head of the log is missing.
    if (job && job.truncated === true) {
      var flag = el("span", "chip tone-warn", "truncated");
      flag.dataset.testid = "log-truncated";
      head.appendChild(flag);
    }

    // Add the heading.
    block.appendChild(head);

    // Any note, such as logs not ready yet.
    var note = firstString(job && job.note);
    if (note) {
      var noteNode = el("p", "job-note", note);
      noteNode.dataset.testid = "log-note";
      block.appendChild(noteNode);
    }

    // The output itself, scrollable and readable by keyboard.
    var text = job && typeof job.text === "string" ? job.text : "";

    if (text) {
      var output = el("pre", "log");
      output.dataset.testid = "log-output";
      // Focusable so the panel can be scrolled from the keyboard.
      output.tabIndex = 0;
      output.setAttribute("aria-label", "Console output for " + name);
      // textContent, never innerHTML. This is whatever the test run printed:
      // attacker-influenced text as far as this page is concerned.
      output.textContent = text;
      block.appendChild(output);
    } else if (!note) {
      block.appendChild(
        el("p", "job-note", "No console output for this job yet."),
      );
    }

    return block;
  }

  // Open or close a run's logs, fetching them the first time.
  function toggleLogs(runId) {
    var entry = logEntry(runId);
    entry.open = !entry.open;

    repaintLogs(runId);

    // Fetched on first open only. After that the Refresh button is how you ask
    // again, so opening and closing a panel costs nothing.
    if (entry.open && !entry.fetched) loadLogs(runId);
  }

  // Redraw a run's logs, in the history row and on its run page.
  function repaintLogs(runId) {
    var bundle = rows[runId];
    var run = findRun(runId);

    if (bundle && run) paintLogRow(bundle, run);
    if (state.view === String(runId)) renderRunViewLogs();
  }

  // Fetch a run's logs (once at a time), marking it loading, then done or
  // failed.
  function loadLogs(runId) {
    var entry = logEntry(runId);
    if (entry.loading) return Promise.resolve();

    // The session epoch, to drop a late answer.
    var epoch = state.epoch;

    // Loading now.
    entry.loading = true;
    entry.error = "";
    entry.version += 1;
    repaintLogs(runId);

    // Ask the server.
    return api("/api/runs/" + encodeURIComponent(runId) + "/logs").then(
      function (payload) {
        // Console output is the last thing that should reappear after sign-out,
        // and the entry captured above is a detached object once state.logs has
        // been replaced - writing to it would be invisible work at best.
        if (stale(epoch)) return;

        // Done: keep them.
        entry.loading = false;
        entry.fetched = true;
        entry.payload = payload;
        entry.version += 1;
        repaintLogs(runId);
      },
      function (error) {
        // A lost session goes back to sign-in.
        if (isSessionLoss(error)) {
          handleSessionLoss();
          return;
        }
        if (stale(epoch)) return;

        // Failed: keep the reason.
        entry.loading = false;
        // Marked fetched even on failure: Try again is the retry, not every
        // toggle of the panel.
        entry.fetched = true;
        entry.error = error.message;
        entry.version += 1;
        repaintLogs(runId);
      },
    );
  }

  // Cancel is offered on two screens, so the message has to land on the one the
  // click came from: dom.historyStatus is on a hidden tab when the press came
  // from the Dashboard. Same shape as startRun(flowId, origin).
  function cancelRun(runId, origin) {
    // Already cancelling: nothing to do.
    if (state.cancelling[runId]) return;

    // The run, its label, and where to report.
    var run = findRun(runId);
    var label = runLabel(run, runId);
    var epoch = state.epoch;
    // The Quick run card's live region sits directly beside Recent runs in the
    // dashboard grid, so it is already in view from where the click happened.
    var statusNode =
      origin === "dashboard"
        ? dom.quickStatus
        : origin === "view"
          ? dom.runViewStatus
          : dom.historyStatus;

    // Mark it cancelling, in the history and the recent runs.
    state.cancelling[runId] = true;
    if (rows[runId] && run) updateHistoryRow(rows[runId], run);
    paintRecentCancel(runId);

    // Ask the server to cancel it.
    api("/api/runs/" + encodeURIComponent(runId) + "/cancel", {
      method: "POST",
    })
      .then(
        function (payload) {
          // Done: say so.
          if (stale(epoch)) return;

          setStatus(
            statusNode,
            firstString(payload && payload.message) ||
              "Cancel requested for " +
                label +
                ". GitHub unwinds the run in the background.",
            "ok",
          );
        },
        function (error) {
          // A lost session goes back to sign-in; other errors are shown.
          if (isSessionLoss(error)) {
            handleSessionLoss();
            return;
          }
          if (stale(epoch)) return;

          setStatus(statusNode, error.message, "bad");
        },
      )
      .then(function () {
        // Then refresh the lists, and the run page if it is open.
        if (stale(epoch)) return null;

        // Refreshed either way: a refusal usually means the run finished while
        // the button was on screen, so the list is the stale part. Both views
        // are refreshed, and only if they have been loaded.
        var work = [refreshRunViews()];
        if (state.view === String(runId)) {
          work.push(loadRunDetail(runId, { quiet: true }));
        }
        return Promise.all(work);
      })
      .then(function () {
        if (stale(epoch)) return;

        // Either way, it is no longer cancelling.
        delete state.cancelling[runId];
        renderHistory();
        if (state.loaded.dashboard) renderDashboard();
        if (state.view) renderRunView();
        schedulePolling();
      });
  }

  // The Dashboard list is rebuilt wholesale, so renderDashboard() here would
  // take focus off the button being pressed. One button, flipped in place -
  // matched on dataset rather than through a selector built from a server-
  // supplied id.
  function paintRecentCancel(runId) {
    // Find the recent run's Cancel button.
    if (!dom.recentRuns) return;

    // Its id, and whether it is cancelling.
    var id = String(runId);
    var busy = Boolean(state.cancelling[id]);

    // Lock or unlock it, and set its word.
    dom.recentRuns
      .querySelectorAll('button[data-testid="recent-run-cancel"]')
      .forEach(function (button) {
        if (button.dataset.runId !== id) return;

        button.disabled = busy;
        button.textContent = busy ? "Cancelling…" : "Cancel";
      });
  }

  // Delegated, not per-button: this list is rebuilt with replaceChildren on
  // every render, so a listener on a button would not survive one.
  function onRecentRunsClick(event) {
    // Cancel or View, from a recent run.
    var button = event.target.closest("button[data-run-id]");
    if (!button || button.disabled) return;

    if (button.dataset.testid === "recent-run-cancel") {
      cancelRun(button.dataset.runId, "dashboard");
    }
    if (button.dataset.testid === "recent-run-view") {
      openRunView(button.dataset.runId);
    }
  }

  // The history's buttons: View, Run again, Cancel, Logs, a job tab, or Refresh
  // logs.
  function onHistoryBodyClick(event) {
    // The button, and its run.
    var button = event.target.closest("button[data-run-id]");
    if (!button || button.disabled) return;

    // Which run, and which button.
    var runId = button.dataset.runId;
    var kind = button.dataset.testid;

    // Do what it says.
    if (kind === "run-view") openRunView(runId);
    if (kind === "run-rerun") rerunFrom(runId, "history");
    if (kind === "run-cancel") cancelRun(runId);
    if (kind === "run-logs") toggleLogs(runId);

    // A job tab, or Refresh logs.
    if (kind === "log-job-tab") {
      selectJob(runId, firstString(button.dataset.jobKey));
      return;
    }
    if (kind === "log-refresh") loadLogs(runId);
  }

  // ──────────────────────────────── users ────────────────────────────────

  function roleOf(user) {
    return firstString(user && user.role) === "admin" ? "admin" : "user";
  }

  // The operator detail, which the server sends only to an administrator. An
  // empty array is the normal case on a healthy runner, and the card is hidden
  // rather than left showing an empty heading.
  //
  // Rendered with textContent, never innerHTML: these strings quote values from
  // the environment, and a value quoted into markup is an injection waiting for
  // the first operator who pastes something odd into an env var.
  function renderConfigDetail() {
    // No card on the page: nothing to do.
    if (!dom.configDetailList) return;

    // The operator detail sent for an admin.
    var details = Array.isArray(state.session && state.session.configDetails)
      ? state.session.configDetails
      : [];

    // One line per problem, and the card shown only when there are any.
    var fragment = document.createDocumentFragment();

    details.forEach(function (line) {
      var item = document.createElement("li");
      item.textContent = String(line);
      fragment.appendChild(item);
    });

    dom.configDetailList.replaceChildren(fragment);
    show(dom.configDetailCard, details.length > 0);
  }

  // The Users tab: the count, how sign-up works, the operator detail, then a
  // row per account.
  function renderUsers() {
    if (!dom.usersBody) return;

    // Who is looking, and how many admins there are.
    var me = state.session ? firstString(state.session.username) : "";
    var admins = state.users.filter(function (user) {
      return roleOf(user) === "admin";
    }).length;

    // The count, the sign-up mode, and whether an invite code is set.
    setText(
      dom.usersCount,
      countLabel(state.users.length, "account", "accounts"),
    );
    setReadout(dom.usersSignupMode, state.signupMode);
    setReadout(dom.usersInviteCode, state.inviteCodeSet ? "set" : "not set");
    renderConfigDetail();

    // One row per account.
    var fragment = document.createDocumentFragment();

    state.users.forEach(function (user) {
      fragment.appendChild(userRow(user, me, admins));
    });

    dom.usersBody.replaceChildren(fragment);

    // A line when there are none, or while loading.
    var empty = state.users.length
      ? ""
      : state.loaded.users
        ? "No accounts to show."
        : "Loading accounts…";
    setText(dom.usersEmpty, empty);
    show(dom.usersEmpty, Boolean(empty));
  }

  // One account's row: name, role, when made, online, and its buttons, locked
  // where the server would refuse.
  function userRow(user, me, adminCount) {
    // Its name and role, and whether it is you, the last admin, from the
    // environment, busy, or waiting for a second click on Delete.
    var username = firstString(user && user.username) || "unknown";
    var role = roleOf(user);
    var isSelf = Boolean(me) && username === me;
    var isLastAdmin = role === "admin" && adminCount <= 1;
    // Declared in TR_USERS. The server refuses every write to these accounts
    // with a 409, so the row shows why rather than offering three buttons that
    // all come back as errors.
    var isEnvDefined = Boolean(user && user.envDefined === true);
    var busy = state.userBusy === username;
    var pending = state.pendingDelete === username;

    // The row.
    var row = el("tr", "user-row");
    row.dataset.testid = "user-row";
    row.dataset.username = username;
    if (isSelf) row.classList.add("is-self");

    // Its name, with "you" and "env" badges.
    var nameCell = el("td", "col-user");
    var name = el("span", "mono", username);
    name.dataset.testid = "user-name";
    nameCell.appendChild(name);
    if (isSelf) nameCell.appendChild(el("span", "badge badge-you", "you"));
    if (isEnvDefined) {
      var envBadge = el("span", "badge badge-env", "env");
      envBadge.dataset.testid = "user-env";
      envBadge.title =
        "Defined in the TR_USERS environment variable, so this runner cannot change it.";
      nameCell.appendChild(envBadge);
    }

    // Its role.
    var roleCell = el("td", "col-role");
    var roleBadge = el("span", "badge" + (role === "admin" ? " is-admin" : ""));
    roleBadge.dataset.testid = "user-role-value";
    setText(roleBadge, role);
    roleCell.appendChild(roleBadge);

    // When it was made.
    var createdCell = el("td", "col-created");
    var created = firstString(user && user.createdAt, user && user.created_at);
    var createdNode = el("span", "mono", relativeTime(created) || "—");
    createdNode.dataset.testid = "user-created";
    createdNode.title = absoluteTime(created);
    createdCell.appendChild(createdNode);

    // Online or not.
    var onlineCell = el("td", "col-online");
    var online = Boolean(user && user.online === true);
    onlineCell.appendChild(
      el("span", "led " + (online ? "is-ok" : "led-idle")),
    );
    // The dot is the quick read; the word is what a screen reader gets, since
    // colour on its own is not a signal.
    var onlineText = el("span", "mono", online ? "online" : "offline");
    onlineText.dataset.testid = "user-online";
    onlineCell.appendChild(onlineText);

    // Its buttons, and why some are locked.
    var actionsCell = el("td", "col-actions");
    var actions = el("div", "row-actions");
    var reasons = [];

    // Both of these are the server's rules, and it refuses either way. A
    // disabled button with the reason next to it beats a click that fails.
    if (isSelf) {
      reasons.push(
        "This is your own account — another admin has to change it.",
      );
    }
    if (isLastAdmin) {
      reasons.push("Last remaining admin — promote somebody else first.");
    }
    if (isEnvDefined) {
      reasons.push(
        "Defined in the environment (TR_USERS) — whoever runs this deployment changes it there, then restarts the runner.",
      );
    }

    // Locked for yourself, the last admin, or an env account.
    var locked = isSelf || isLastAdmin || isEnvDefined;

    // Promote or Demote.
    var roleButton = el(
      "button",
      "btn btn-tiny",
      role === "admin" ? "Demote" : "Promote",
    );
    roleButton.type = "button";
    roleButton.dataset.testid = "user-role";
    roleButton.dataset.username = username;
    roleButton.dataset.nextRole = role === "admin" ? "user" : "admin";
    roleButton.disabled = busy || locked;
    roleButton.setAttribute(
      "aria-label",
      (role === "admin" ? "Demote " : "Promote ") + username,
    );
    if (locked) roleButton.title = reasons.join(" ");
    actions.appendChild(roleButton);

    // Reset password.
    var passwordButton = el("button", "btn btn-tiny", "Reset password");
    passwordButton.type = "button";
    passwordButton.dataset.testid = "user-password";
    passwordButton.dataset.username = username;
    // Resetting your own password locks nobody out, and the server allows it -
    // so `locked` is not the condition here. An env account is the exception:
    // its password lives in the environment.
    passwordButton.disabled = busy || isEnvDefined;
    passwordButton.setAttribute("aria-label", "Reset password for " + username);
    if (isEnvDefined) passwordButton.title = reasons.join(" ");
    actions.appendChild(passwordButton);

    // Delete, which asks for a second click.
    var deleteButton = el(
      "button",
      "btn btn-tiny btn-danger",
      pending ? "Confirm delete" : "Delete",
    );
    deleteButton.type = "button";
    deleteButton.dataset.testid = "user-delete";
    deleteButton.dataset.username = username;
    deleteButton.disabled = busy || locked;
    deleteButton.setAttribute(
      "aria-label",
      (pending ? "Confirm deleting " : "Delete ") + username,
    );
    if (locked) deleteButton.title = reasons.join(" ");
    if (pending) deleteButton.classList.add("is-armed");
    actions.appendChild(deleteButton);

    // Keep, while Delete waits for its second click.
    if (pending) {
      var keepButton = el("button", "btn btn-tiny", "Keep");
      keepButton.type = "button";
      keepButton.dataset.testid = "user-delete-cancel";
      keepButton.dataset.username = username;
      keepButton.setAttribute("aria-label", "Keep " + username);
      actions.appendChild(keepButton);
    }

    // What it is doing now.
    if (busy && state.userBusyLabel) {
      actions.appendChild(el("span", "row-note", state.userBusyLabel));
    }

    // Put the cells in the row.
    actionsCell.appendChild(actions);

    [nameCell, roleCell, createdCell, onlineCell, actionsCell].forEach(
      function (cell) {
        row.appendChild(cell);
      },
    );

    // No visible explanation. Every reason a control is unavailable is already
    // on that control as a `title`, so the answer is one hover away from the
    // button it applies to - which is closer than a paragraph under the row and
    // costs no space at all. A sentence per row turned a table into a document.
    return row;
  }

  // Put the keyboard focus back on an account's button.
  function focusUserButton(username, testid) {
    if (!dom.usersBody) return;

    var button = dom.usersBody.querySelector(
      '[data-testid="' +
        testid +
        '"][data-username="' +
        cssEscape(username) +
        '"]',
    );

    if (button && !button.disabled) button.focus();
  }

  // Usernames are already restricted to letters, digits, dot, underscore, at
  // and hyphen, but this value ends up in a selector, so escape it rather than
  // trusting that restriction to stay exactly as it is.
  function cssEscape(value) {
    if (window.CSS && typeof window.CSS.escape === "function") {
      return window.CSS.escape(value);
    }

    // A fallback for old browsers.
    return String(value).replace(/["\\]/g, "\\$&");
  }

  // The Users table's buttons.
  function onUsersBodyClick(event) {
    var button = event.target.closest("button[data-username]");
    if (!button || button.disabled) return;

    // Which account, and which button.
    var username = button.dataset.username;
    var kind = button.dataset.testid;

    // Promote or Demote.
    if (kind === "user-role") {
      setUserRole(username, button.dataset.nextRole);
      return;
    }

    // Reset password.
    if (kind === "user-password") {
      resetUserPassword(username);
      return;
    }

    // Keep: stop the delete.
    if (kind === "user-delete-cancel") {
      state.pendingDelete = "";
      setStatus(dom.usersStatus, "");
      renderUsers();
      focusUserButton(username, "user-delete");
      return;
    }

    // Delete: the first click asks for a second one.
    if (kind === "user-delete") {
      // Two clicks rather than a browser dialog: the confirm step stays in the
      // row it belongs to, where a keyboard, a screen reader and a test can
      // all see it.
      if (state.pendingDelete !== username) {
        state.pendingDelete = username;
        setStatus(
          dom.usersStatus,
          "Deleting " +
            username +
            " removes the account and signs them out. Press Confirm delete " +
            "to go ahead.",
          "warn",
        );
        renderUsers();
        focusUserButton(username, "user-delete");
        return;
      }

      // The second click deletes.
      deleteUser(username);
    }
  }

  // Mark an account busy while its change is sent.
  function beginUserAction(username, label) {
    state.userBusy = username;
    state.userBusyLabel = label;
    renderUsers();
  }

  // Done: unmark it, and reload the accounts.
  function endUserAction() {
    state.userBusy = "";
    state.userBusyLabel = "";

    if (state.screen !== "runner") return Promise.resolve();

    return loadUsers({ quiet: true });
  }

  // Promote or demote an account, then reload the list.
  function setUserRole(username, nextRole) {
    if (state.userBusy) return;

    var epoch = state.epoch;

    // Mark it busy.
    beginUserAction(
      username,
      nextRole === "admin" ? "Promoting…" : "Demoting…",
    );

    // Ask the server; its message, or the error, goes in the status line.
    api("/api/users/" + encodeURIComponent(username), {
      method: "PATCH",
      body: { role: nextRole },
    })
      .then(
        function (payload) {
          if (stale(epoch)) return;

          setStatus(
            dom.usersStatus,
            firstString(payload && payload.message) ||
              username + " is now " + nextRole + ".",
            "ok",
          );
        },
        function (error) {
          if (isSessionLoss(error)) {
            handleSessionLoss();
            return;
          }
          if (stale(epoch)) return;

          setStatus(dom.usersStatus, error.message, "bad");
        },
      )
      .then(endUserAction);
  }

  // Reset an account's password to one the admin types.
  function resetUserPassword(username) {
    if (state.userBusy) return;

    // window.prompt is the honest tool for this: the value is used once, in one
    // request. It never lands in state, in storage, or in a form field a
    // browser would offer to remember.
    var password = window.prompt("New password for " + username + ":", "");

    if (password === null) return; // cancelled

    // Nothing typed: nothing changes.
    if (password === "") {
      setStatus(
        dom.usersStatus,
        "No password entered. Nothing changed.",
        "warn",
      );
      return;
    }

    var epoch = state.epoch;

    // Mark it busy.
    beginUserAction(username, "Resetting…");

    // Ask the server.
    api("/api/users/" + encodeURIComponent(username) + "/password", {
      method: "POST",
      // Sent exactly as typed. Leading and trailing spaces are legal in a
      // passphrase, and trimming one away here would lock somebody out.
      body: { password: password },
    })
      .then(
        function (payload) {
          if (stale(epoch)) return;

          setStatus(
            dom.usersStatus,
            firstString(payload && payload.message) ||
              "Password reset for " +
                username +
                ". Pass it on somewhere other than this page.",
            "ok",
          );
        },
        function (error) {
          if (isSessionLoss(error)) {
            handleSessionLoss();
            return;
          }
          if (stale(epoch)) return;

          setStatus(dom.usersStatus, error.message, "bad");
        },
      )
      .then(endUserAction);
  }

  // Delete an account, then reload the list.
  function deleteUser(username) {
    if (state.userBusy) return;

    var epoch = state.epoch;

    // Mark it busy.
    beginUserAction(username, "Deleting…");

    // Ask the server.
    api("/api/users/" + encodeURIComponent(username), { method: "DELETE" })
      .then(
        function (payload) {
          if (stale(epoch)) return;

          state.pendingDelete = "";
          setStatus(
            dom.usersStatus,
            firstString(payload && payload.message) ||
              username + " has been deleted.",
            "ok",
          );
        },
        function (error) {
          if (isSessionLoss(error)) {
            handleSessionLoss();
            return;
          }
          if (stale(epoch)) return;

          setStatus(dom.usersStatus, error.message, "bad");
        },
      )
      .then(endUserAction);
  }

  // ─────────────────────────────── one run ───────────────────────────────
  //
  // The page a colleague watches after pressing Start: the three stages of
  // the run, the facts about it, which tests failed, the files it produced
  // and the console output. Reached from Run, from History and from the
  // Dashboard; left by any tab or the back button.

  function openRunView(runId, options) {
    // Open a run's own page: hide the tab panels, draw it, load its logs and
    // detail, and start its clock.
    var id = String(runId);

    state.view = id;
    state.tab = "view";

    // Its own address, so a refresh, a new tab or Back comes back to it: a new
    // step for Back when opened from a button, in place when opened from the
    // address itself.
    writeAddress({ run: id }, Boolean(options && options.fromAddress));

    // A fresh count of tries for this run.
    state.viewFailures = 0;

    // Show only the run page.
    Object.keys(dom.panels).forEach(function (key) {
      show(dom.panels[key], key === "view");
    });

    // Mark the tabs, clear the status, and draw it.
    paintTabs();
    setStatus(dom.runViewStatus, "");
    renderRunView();

    // Logs load with the page. One fetch; the Refresh button is for more.
    // `open` is left alone: it belongs to the History row's own toggle.
    var entry = logEntry(id);
    if (!entry.fetched) loadLogs(id);

    // Load its detail, then adjust the refresh.
    loadRunDetail(id, { quiet: false }).then(function () {
      schedulePolling();
    });
    startElapsedClock();

    // The suite's name and Run again come from the catalog. Reached from a
    // tab it is already loaded; opened straight from its address (a refresh,
    // a new tab, a link) it is not, and the title would read "group-smoke".
    if (!state.loaded.flows) {
      loadFlows({ quiet: true }).then(function () {
        if (state.view === id) renderRunView();
      });
    }

    // Focus the page, and go to the top.
    if (dom.panels.view) dom.panels.view.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }

  // Back to the History tab.
  function closeRunView() {
    state.view = "";
    stopElapsedClock();
    setTab("history");
  }

  // Fetch a run's detail: its run, jobs and artifacts.
  function loadRunDetail(runId, options) {
    var id = String(runId);
    var quiet = Boolean(options && options.quiet);
    var epoch = state.epoch;

    return api("/api/runs/" + encodeURIComponent(id)).then(
      function (payload) {
        if (stale(epoch)) return;

        // Keep it, and update its row in the history.
        delete state.detailError[id];
        state.detail[id] = {
          run: payload && payload.run ? payload.run : null,
          jobs: Array.isArray(payload && payload.jobs) ? payload.jobs : [],
          artifacts: Array.isArray(payload && payload.artifacts)
            ? payload.artifacts
            : [],
        };

        // History and the Dashboard describe the same run; keep them in step
        // with what the run page just learned.
        if (state.detail[id].run) {
          state.runs = state.runs.map(function (existing) {
            return runIdOf(existing) === id ? state.detail[id].run : existing;
          });
          if (state.loaded.history) renderHistory();
        }

        // Once it has finished: fetch its results, clear the start notice, and
        // fetch its logs one last time.
        var run = state.detail[id].run;

        if (run && !isActiveRun(run)) {
          if (!state.results[id]) loadResults(id);

          if (state.startNotice === id) {
            state.startNotice = "";
            setStatus(dom.runViewStatus, "");
          }

          // The final console output, once, now that nothing more is coming.
          var entry = logEntry(id);
          if (entry.fetched && !entry.final) {
            entry.final = true;
            loadLogs(id);
          }
        }

        // Redraw the page if it is open.
        if (state.view === id) renderRunView();
      },
      function (error) {
        if (isSessionLoss(error)) {
          handleSessionLoss();
          return;
        }
        if (stale(epoch)) return;

        // Nothing about this run has ever loaded (an address for a run that is
        // not there, or not this runner's): say so on the page, and count it,
        // so the page stops asking after three tries instead of every five
        // seconds for ever. A run already on screen keeps retrying as before.
        if (!state.detail[id]) {
          state.detailError[id] = error.message;
          state.viewFailures += 1;
        }

        // Show the error, unless a quiet refresh failed while the page already
        // has data.
        if (!quiet || !state.detail[id]) {
          setStatus(dom.runViewStatus, error.message, "bad");
        }
        if (state.view === id) renderRunView();
      },
    );
  }

  // Fetch a run's results (which tests failed).
  function loadResults(runId) {
    var id = String(runId);
    var epoch = state.epoch;

    // Loading.
    state.results[id] = { loading: true };

    return api("/api/runs/" + encodeURIComponent(id) + "/results").then(
      function (payload) {
        if (stale(epoch)) return;

        // Keep them, or why there are none.
        state.results[id] = payload || { available: false };
        if (state.view === id) renderRunView();
      },
      function (error) {
        if (isSessionLoss(error)) {
          handleSessionLoss();
          return;
        }
        if (stale(epoch)) return;

        state.results[id] = { available: false, reason: error.message };
        if (state.view === id) renderRunView();
      },
    );
  }

  // A job's kind, by its name: plan, report, or a test job.
  function jobKindOf(job) {
    var name = firstString(job && job.name).toLowerCase();
    var segments = name.split("/");
    var base = segments[segments.length - 1].trim();

    if (base === "plan") return "plan";
    if (base === "report") return "report";

    return "test";
  }

  // A job's status and conclusion, in lower case.
  function jobStatusOf(job) {
    return firstString(job && job.status).toLowerCase();
  }

  function jobConclusionOf(job) {
    return firstString(job && job.conclusion).toLowerCase();
  }

  // One stage of the rail from its jobs: a tone, a sentence and a duration.
  function stageState(jobs, run, stage) {
    // Whether the run is going, or was cancelled.
    var active = run ? isActiveRun(run) : true;
    var cancelled = run && outcomeOf(run) === "cancelled";

    // No jobs of this stage yet: cancelled, didn't run, or waiting.
    if (!jobs.length) {
      if (cancelled)
        return { tone: "mute", text: "Cancelled before it started" };
      if (!active) return { tone: "mute", text: "Did not run" };

      return {
        tone: "wait",
        text:
          stage === "plan"
            ? "Waiting for a machine"
            : stage === "tests"
              ? "After Plan"
              : "After the tests",
      };
    }

    // Its jobs by state, and when they started and finished.
    var running = jobs.filter(function (job) {
      return jobStatusOf(job) === "in_progress";
    });
    var queued = jobs.filter(function (job) {
      return (
        jobStatusOf(job) !== "completed" && jobStatusOf(job) !== "in_progress"
      );
    });
    var done = jobs.filter(function (job) {
      return jobStatusOf(job) === "completed";
    });
    var failed = done.filter(function (job) {
      var conclusion = jobConclusionOf(job);
      return (
        conclusion === "failure" ||
        conclusion === "timed_out" ||
        conclusion === "startup_failure"
      );
    });
    var stopped = done.filter(function (job) {
      return jobConclusionOf(job) === "cancelled";
    });
    var skipped = done.filter(function (job) {
      return jobConclusionOf(job) === "skipped";
    });
    var since = jobs
      .map(function (job) {
        return firstString(job.startedAt, job.started_at);
      })
      .filter(Boolean)
      .sort()[0];
    var until = jobs
      .map(function (job) {
        return firstString(job.completedAt, job.completed_at);
      })
      .filter(Boolean)
      .sort()
      .pop();
    var span = done.length === jobs.length ? spanText(since, until) : "";

    // Some running or done: still working.
    if (running.length || (done.length && done.length < jobs.length)) {
      var text =
        stage === "tests"
          ? jobs.length > 1
            ? done.length +
              " of " +
              countLabel(jobs.length, "machine", "machines") +
              " done"
            : "Running the tests"
          : stage === "plan"
            ? "Working out what to run"
            : "Merging the reports";

      return { tone: "run", text: text, since: since };
    }

    // A job GitHub has created but no machine has picked up yet.
    if (queued.length === jobs.length) {
      return { tone: "wait", text: "Waiting for a machine" };
    }

    // All skipped.
    if (skipped.length === jobs.length) {
      return { tone: "mute", text: "Skipped" };
    }

    // Any cancelled.
    if (stopped.length) {
      return { tone: "warn", text: "Cancelled", span: span };
    }

    // Any failed.
    if (failed.length) {
      return {
        tone: "bad",
        text:
          stage === "tests"
            ? jobs.length > 1
              ? failed.length +
                " of " +
                countLabel(jobs.length, "machine", "machines") +
                " failed"
              : "Tests failed"
            : stage === "plan"
              ? "Broke before the tests"
              : "Reporting failed",
        span: span,
      };
    }

    // Otherwise passed.
    return {
      tone: "ok",
      text:
        stage === "tests"
          ? jobs.length > 1
            ? "All " + jobs.length + " machines passed"
            : "Tests passed"
          : stage === "plan"
            ? "Done"
            : "Report ready",
      span: span,
    };
  }

  // One step on the progress rail: its number (or a tick or cross), its name,
  // and its state, with a ticking time while it runs.
  function railStep(index, name, stateInfo) {
    var item = el("li", "rail-step is-" + stateInfo.tone);
    item.dataset.testid = "rail-step";
    item.dataset.stage = name.toLowerCase();
    item.dataset.state = stateInfo.tone;

    var top = el("div", "rail-top");
    var dot = el("span", "rail-dot");

    if (stateInfo.tone === "ok") dot.appendChild(svgIcon("check"));
    else if (stateInfo.tone === "bad") dot.appendChild(svgIcon("x"));
    else dot.textContent = String(index);

    top.appendChild(dot);
    top.appendChild(el("span", "rail-name", name));
    item.appendChild(top);

    var line = el("span", "rail-state");
    line.dataset.testid = "rail-state";
    var text = stateInfo.text;

    if (stateInfo.span) text += " · " + stateInfo.span;
    line.textContent = text;

    if (stateInfo.tone === "run" && stateInfo.since) {
      var ticking = el("span", null, " · " + spanText(stateInfo.since, null));
      ticking.dataset.since = stateInfo.since;
      line.appendChild(ticking);
    }

    item.appendChild(line);

    return item;
  }

  // The progress rail: Plan, Tests and Report, from the run's jobs.
  function renderRail(run, jobs) {
    if (!dom.runViewSteps) return;

    // The jobs of each stage.
    var plan = jobs.filter(function (job) {
      return jobKindOf(job) === "plan";
    });
    var tests = jobs.filter(function (job) {
      return jobKindOf(job) === "test";
    });
    var report = jobs.filter(function (job) {
      return jobKindOf(job) === "report";
    });

    dom.runViewSteps.replaceChildren(
      railStep(1, "Plan", stageState(plan, run, "plan")),
      railStep(2, "Tests", stageState(tests, run, "tests")),
      railStep(3, "Report", stageState(report, run, "report")),
    );
  }

  // The run page's facts: flow, what it checks, who started it, when, how long,
  // why, branch and run.
  function renderFacts(run) {
    var list = dom.runViewFacts;
    if (!list) return;

    list.replaceChildren();

    // Flow, flow id, and what it checks.
    var flow = runFlowOf(run);
    confirmFact(list, "Flow", flow ? flowLabel(flow) : runTitleOf(run));
    confirmFact(list, "Flow id", runFlowIdOf(run) || "—", "mono");

    if (flow && flowSummary(flow)) {
      confirmFact(list, "Checks", flowSummary(flow));
    }

    // Who started it, and when.
    var requester = runRequesterOf(run);
    confirmFact(list, "Started by", requester || "not recorded");

    var started = runStartedAt(run);
    confirmFact(list, "Started", absoluteTime(started) || "—");

    // How long, which keeps ticking while it runs.
    var took = el("dd", "mono", durationText(run));
    took.dataset.took = "";
    took.dataset.testid = "run-view-took";
    list.appendChild(el("dt", null, isActiveRun(run) ? "Running for" : "Took"));
    list.appendChild(took);

    // Why, the branch, and the run.
    var note = runReasonNoteOf(run);
    if (note) confirmFact(list, "Reason", "“" + note + "”");

    var branch = firstString(run && run.headBranch, run && run.head_branch);
    if (branch) confirmFact(list, "Branch", branch, "mono");

    confirmFact(list, "Run", runLabel(run) + " · " + runIdOf(run), "mono");
  }

  // One count in the results: a number and its word.
  function resultCount(label, value, tone) {
    var box = el("div", "result-count" + (tone ? " is-" + tone : ""));
    box.appendChild(el("span", "result-num", String(value)));
    box.appendChild(el("span", "result-key", label));
    return box;
  }

  // One failed or flaky test: its title, where it is, and its error.
  function failureItem(failure, flaky) {
    var item = el("li", "failure" + (flaky ? " is-flaky" : ""));
    item.dataset.testid = flaky ? "run-view-flaky" : "run-view-failure";

    item.appendChild(
      el("p", "failure-title", firstString(failure.title) || "untitled"),
    );

    // Its file and line, and its project when not the default.
    var where = [
      firstString(failure.file),
      failure.line ? ":" + failure.line : "",
    ]
      .join("")
      .trim();
    var project = firstString(failure.project);
    if (where || project) {
      item.appendChild(
        el(
          "p",
          "failure-where",
          [where, project && project !== "default" ? project : ""]
            .filter(Boolean)
            .join(" · "),
        ),
      );
    }

    // Its error.
    var message = firstString(failure.message);
    if (message) {
      var pre = el("pre", "failure-message");
      // textContent, never innerHTML: this is whatever the test printed.
      pre.textContent = message;
      item.appendChild(pre);
    }

    return item;
  }

  // The run page's results: what is happening, why there is no verdict, or the
  // counts and failures.
  function renderResults(run) {
    var box = dom.runViewResults;
    if (!box) return;

    box.replaceChildren();

    // The outcome, and the server's note.
    var outcome = outcomeOf(run);
    var note = firstString(run && run.outcomeNote);

    // Still going: waiting or running.
    if (isActiveRun(run)) {
      box.appendChild(
        el(
          "p",
          "result-note",
          outcome === "queued"
            ? "Waiting for a machine on GitHub. The tests start the moment one is free."
            : "The tests are running. What failed, if anything, is listed here the moment the run finishes.",
        ),
      );
      return;
    }

    // The server's note on the outcome.
    if (note) {
      var noteNode = el(
        "p",
        "result-note tone-" + toneForOutcome(outcome),
        note,
      );
      noteNode.dataset.testid = "run-view-outcome-note";
      box.appendChild(noteNode);
    }

    // This run's results.
    var results = state.results[state.view];

    // Still being read.
    if (!results || results.loading) {
      box.appendChild(el("p", "result-note", "Reading the results…"));
      return;
    }

    // No results: say why (after "Every test passed." for a pass).
    if (!results.available) {
      if (outcome === "passed" && !note) {
        box.appendChild(el("p", "result-note", "Every test passed."));
      }
      var reason = el(
        "p",
        "result-note",
        firstString(results.reason) || "No results file for this run.",
      );
      reason.dataset.testid = "run-view-results-unavailable";
      box.appendChild(reason);
      return;
    }

    // The counts: passed, failed, flaky, skipped, and the test time.
    var counts = el("div", "result-counts");
    counts.dataset.testid = "run-view-counts";
    counts.appendChild(resultCount("passed", numberOf(results.passed), "ok"));
    counts.appendChild(
      resultCount(
        "failed",
        numberOf(results.failed),
        numberOf(results.failed) ? "bad" : "",
      ),
    );
    if (numberOf(results.flaky)) {
      counts.appendChild(resultCount("flaky", numberOf(results.flaky), "warn"));
    }
    if (numberOf(results.skipped)) {
      counts.appendChild(resultCount("skipped", numberOf(results.skipped), ""));
    }
    if (Number.isFinite(results.durationMs)) {
      counts.appendChild(
        resultCount(
          "test time",
          clockText(Math.round(results.durationMs / 1000)),
          "",
        ),
      );
    }
    box.appendChild(counts);

    // The failed and flaky tests.
    var failures = Array.isArray(results.failures) ? results.failures : [];
    var flaky = Array.isArray(results.flakyTests) ? results.flakyTests : [];

    // What failed, and how many more are only on GitHub.
    if (failures.length) {
      box.appendChild(
        el("p", "result-note", "What failed, in the words of the test:"),
      );
      var list = el("ul", "failures");
      list.dataset.testid = "run-view-failures";
      failures.forEach(function (failure) {
        list.appendChild(failureItem(failure, false));
      });
      box.appendChild(list);

      if (numberOf(results.failuresOmitted)) {
        box.appendChild(
          el(
            "p",
            "result-note",
            "And " +
              countLabel(
                numberOf(results.failuresOmitted),
                "more failure",
                "more failures",
              ) +
              " in the report on GitHub.",
          ),
        );
      }
    } else if (outcome === "passed") {
      box.appendChild(el("p", "result-note", "Every test passed."));
    }

    // What passed only on a retry.
    if (flaky.length) {
      box.appendChild(
        el("p", "result-note", "Passed on a retry, which is worth a look:"),
      );
      var flakyList = el("ul", "failures");
      flaky.forEach(function (failure) {
        flakyList.appendChild(failureItem(failure, true));
      });
      box.appendChild(flakyList);
    }
  }

  // A size in B, KB or MB.
  function sizeText(bytes) {
    var value = numberOf(bytes);

    if (value < 1024) return value + " B";
    if (value < 1024 * 1024) return Math.round(value / 1024) + " KB";

    return (value / (1024 * 1024)).toFixed(1) + " MB";
  }

  // What each artifact is, in words.
  function artifactWords(name) {
    if (/^remote-test-report-/.test(name)) return "The HTML report, for people";
    if (name === "remote-test-results")
      return "The results file this page reads";
    if (/^remote-test-blob-/.test(name))
      return "One machine's share of the report";
    if (/^remote-test-artifacts-/.test(name))
      return "Traces and screenshots from one machine";
    if (/^remote-test-plan-/.test(name)) return "What Plan decided to run";

    return "";
  }

  // The run's files: name, size (or expired), and what each is for.
  function renderArtifacts(run, artifacts) {
    var list = dom.runViewArtifacts;
    if (!list) return;

    list.replaceChildren();

    // None yet, or none left.
    if (!artifacts.length) {
      list.appendChild(
        el(
          "li",
          "result-note",
          isActiveRun(run)
            ? "Nothing yet. Files appear as each stage finishes."
            : "This run left no files.",
        ),
      );
      return;
    }

    // One item per file.
    artifacts.forEach(function (artifact) {
      var item = el("li", "artifact");
      item.dataset.testid = "run-view-artifact";
      item.appendChild(svgIcon("file"));
      item.appendChild(el("span", "artifact-name", firstString(artifact.name)));
      item.appendChild(
        el(
          "span",
          "artifact-size",
          artifact.expired ? "expired" : sizeText(artifact.sizeInBytes),
        ),
      );

      var words = artifactWords(firstString(artifact.name));
      if (words) item.appendChild(el("span", "artifact-note", words));

      list.appendChild(item);
    });
  }

  // The run page's logs, scrolled to the end.
  function renderRunViewLogs() {
    if (!dom.runViewLogs || !state.view) return;

    // The run, and its log state.
    var run = findRun(state.view);
    var entry = logEntry(state.view);

    if (!run) {
      dom.runViewLogs.replaceChildren();
      return;
    }

    // Draw them.
    dom.runViewLogs.replaceChildren(logsView(entry, run));

    dom.runViewLogs
      .querySelectorAll('[data-testid="log-output"]')
      .forEach(function (node) {
        node.scrollTop = node.scrollHeight;
      });
  }

  // The run page: title, subtitle, outcome, buttons, rail, facts, results,
  // files and logs.
  function renderRunView() {
    var id = state.view;
    if (!id) return;

    // The run, its jobs and its files.
    var detail = state.detail[id];
    var run = (detail && detail.run) || findRun(id);
    var jobs = detail ? detail.jobs : [];
    var artifacts = detail ? detail.artifacts : [];

    // Not loaded yet: a placeholder page, or why it could not be loaded (the
    // server's own words are on the status line under it).
    if (!run) {
      setText(dom.runViewTitle, "Run " + id);
      setText(
        dom.runViewSubtitle,
        state.detailError[id]
          ? "Could not load this run. Check the number, or find it in History."
          : "Loading…",
      );
      dom.runViewOutcome.className = "pill";
      setText(dom.runViewOutcome, "—");
      show(dom.runViewCancel, false);
      show(dom.runViewOpen, false);
      dom.runViewRerun.disabled = true;
      if (dom.runViewSteps) dom.runViewSteps.replaceChildren();
      if (dom.runViewFacts) dom.runViewFacts.replaceChildren();
      if (dom.runViewResults) dom.runViewResults.replaceChildren();
      if (dom.runViewArtifacts) dom.runViewArtifacts.replaceChildren();
      return;
    }

    // The title, and who started it and when.
    setText(dom.runViewTitle, runDisplayName(run));

    var requester = runRequesterOf(run);
    var when = relativeTime(runStartedAt(run));
    setText(
      dom.runViewSubtitle,
      [
        runLabel(run),
        requester ? "started by " + requester : "",
        when ? "started " + when : "",
      ]
        .filter(Boolean)
        .join(" · "),
    );

    // The outcome pill.
    var pill = outcomePill(run, false);
    pill.dataset.testid = "run-view-outcome";
    dom.runViewOutcome.replaceWith(pill);
    dom.runViewOutcome = pill;

    // Cancel while it runs, Open on GitHub, and Run again while the flow
    // exists.
    show(dom.runViewCancel, isActiveRun(run));
    dom.runViewCancel.disabled = Boolean(state.cancelling[id]);
    dom.runViewCancel.textContent = state.cancelling[id]
      ? "Cancelling…"
      : "Cancel run";

    var href = runUrl(run);
    show(dom.runViewOpen, Boolean(href));
    if (href) dom.runViewOpen.href = href;

    dom.runViewRerun.disabled = !runFlowOf(run) || Boolean(state.starting);

    // Then each section.
    renderRail(run, jobs);
    renderFacts(run);
    renderResults(run);
    renderArtifacts(run, artifacts);
    renderRunViewLogs();
    updateTabCounts();
  }

  // The seconds tick while a run is live: only the two or three numbers that
  // change, never the whole page, so an open log stays where it was.
  function paintElapsed() {
    // Tick the run page's times once a second while it runs.
    if (!state.view) return;

    var run = findRun(state.view);
    if (!run || !isActiveRun(run)) return;

    var took =
      dom.runViewFacts && dom.runViewFacts.querySelector("[data-took]");
    if (took) took.textContent = durationText(run);

    if (dom.runViewSteps) {
      dom.runViewSteps
        .querySelectorAll("[data-since]")
        .forEach(function (node) {
          node.textContent = " · " + spanText(node.dataset.since, null);
        });
    }
  }

  // Start the one-second clock.
  function startElapsedClock() {
    stopElapsedClock();
    state.elapsedTimer = window.setInterval(paintElapsed, 1000);
  }

  // Stop it.
  function stopElapsedClock() {
    if (state.elapsedTimer) {
      window.clearInterval(state.elapsedTimer);
      state.elapsedTimer = null;
    }
  }

  // Start the same flow again, through the same question as the first time.
  function rerunFrom(runId, origin) {
    // The run, its flow, and where to report.
    var run = findRun(runId);
    var flow = run ? runFlowOf(run) : null;
    var statusNode =
      origin === "history" ? dom.historyStatus : dom.runViewStatus;

    // Gone from the catalog: say so.
    if (!flow) {
      setStatus(
        statusNode,
        "That flow is no longer in the catalog, so it cannot be run again from here.",
        "bad",
      );
      return;
    }

    // Run it again, through the confirm dialog.
    if (origin === "history") {
      openConfirm(flow.id, "history");
      return;
    }

    openConfirm(flow.id, "view");
  }

  // The run page's log buttons: a job tab, or Refresh logs.
  function onRunViewLogsClick(event) {
    var button = event.target.closest("button[data-run-id]");
    if (!button || button.disabled) return;

    var runId = button.dataset.runId;
    var kind = button.dataset.testid;

    if (kind === "log-job-tab") {
      selectJob(runId, firstString(button.dataset.jobKey));
      return;
    }
    if (kind === "log-refresh") loadLogs(runId);
  }

  // ────────────────────────────── polling ──────────────────────────────

  function pollingWanted() {
    // Keep refreshing only when signed in, on a tab that shows runs, while
    // visible, within the budget, and while something is going.
    if (state.screen !== "runner") return false;

    // The run page polls its own run while that run is live. Three tries that
    // loaded nothing (a wrong address) and it stops.
    if (state.tab === "view") {
      if (!state.view || document.hidden) return false;
      if (state.pollFailures >= MAX_POLL_FAILURES) return false;
      if (state.viewFailures >= MAX_POLL_FAILURES) return false;

      var viewed = state.detail[state.view];
      return !viewed || !viewed.run || isActiveRun(viewed.run);
    }
    // History and the Dashboard both show live run state, and both offer
    // Cancel, so both are allowed to spend requests keeping themselves fresh.
    // A Cancel on a row that never refreshes is a lie: GitHub unwinds the run
    // asynchronously, so without a tick the row keeps offering a button whose
    // second press is a 409. Every other tab shows no runs of its own, but the
    // Running now line above it does, so it refreshes only while that line
    // has a run on it (below), never otherwise.
    if (document.hidden) return false;
    if (state.pollCycles >= MAX_POLL_CYCLES) return false;
    if (state.pollFailures >= MAX_POLL_FAILURES) return false;

    // Just after starting a run, until it appears.
    if (
      state.awaitingRunSince &&
      Date.now() - state.awaitingRunSince < AWAIT_RUN_MS
    ) {
      return true;
    }

    // Not state.runs directly: on the Dashboard of a session that has never
    // opened History that array is empty, and the five recent rows are the only
    // thing that knows a run is still going.
    if (state.tab === "history" || state.tab === "dashboard") {
      return activeRunCount() > 0;
    }

    // Run, Reports, Triage, Users: only for the Running now line.
    return liveRuns().length > 0;
  }

  // Stop refreshing.
  function stopPolling() {
    if (state.pollTimer) {
      window.clearTimeout(state.pollTimer);
      state.pollTimer = null;
    }
    show(dom.historyPolling, false);
  }

  // Refresh again in 5 seconds when wanted: the run page, the dashboard or the
  // history.
  function schedulePolling() {
    stopPolling();

    if (!pollingWanted()) return;

    // The indicator lives inside the History card, so it is only shown there
    // even though the Dashboard polls on the same budget.
    show(dom.historyPolling, state.tab === "history");
    state.pollTimer = window.setTimeout(function () {
      state.pollTimer = null;
      state.pollCycles += 1;

      // One request per tick either way: refresh whichever view is on screen.
      // On a tab that only refreshes for the Running now line, the run list
      // is read in the background (see loadRuns).
      var tick =
        state.tab === "view"
          ? loadRunDetail(state.view, { quiet: true })
          : state.tab === "dashboard"
            ? loadDashboard({ quiet: true })
            : loadRuns({
                quiet: true,
                background: state.tab !== "history",
              });

      // Then plan the next one.
      tick.then(function () {
        schedulePolling();
      });
    }, POLL_MS);
  }

  // Counters reset on anything that means "the operator is watching again".
  function resetPollBudget() {
    state.pollCycles = 0;
    state.pollFailures = 0;
  }

  // ─────────────────────────────── loading ───────────────────────────────

  function loadSession() {
    return api("/api/session").then(function (payload) {
      state.session = payload || {};
      return state.session;
    });
  }

  // ─────────────────────────── reports & triage ───────────────────────────
  //
  // Both tabs read one payload, GET /api/reports, under one set of filters,
  // so moving between them never fetches twice and never disagrees. Every
  // chart is SVG built here with createElementNS: the page loads no chart
  // library (the CSP allows scripts from this origin only) and nothing is
  // written with innerHTML, because test titles and error messages are text
  // somebody else wrote.

  var REPORT_WINDOW_WORDS = {
    "1d": "last 24 hours",
    "7d": "last 7 days",
    "14d": "last 14 days",
  };

  // The four ways a test ends, in the order every chart and legend uses.
  var TEST_PARTS = [
    { key: "passed", label: "Passed", tone: "ok" },
    { key: "failed", label: "Failed", tone: "bad" },
    { key: "flaky", label: "Flaky", tone: "warn" },
    { key: "skipped", label: "Skipped", tone: "mute" },
  ];

  // Categories have no fixed colour of their own. The most common take the
  // first seven colours of the ring, by count; the rest share the eighth, as
  // "Other" in the donut, so no two slices ever wear the same colour.
  var SERIES_COUNT = 8;
  var OTHER_SERIES = SERIES_COUNT - 1;

  // The Reports and Triage elements, found once.
  var reportDom = {
    reports: {
      window: pick("reports-period"),
      refresh: pick("reports-refresh"),
      error: pick("reports-error"),
      status: pick("reports-status"),
      filters: pick("reports-filters"),
      passRate: pick("report-pass-rate"),
      passRateNote: pick("report-pass-rate-note"),
      runs: pick("report-runs"),
      runsNote: pick("report-runs-note"),
      tests: pick("report-tests"),
      testsNote: pick("report-tests-note"),
      duration: pick("report-duration"),
      durationNote: pick("report-duration-note"),
      outcomes: pick("chart-outcomes"),
      categories: pick("chart-categories"),
      rate: pick("chart-pass-rate"),
      stack: pick("chart-tests"),
      seconds: pick("chart-duration"),
      flows: pick("chart-flows"),
    },
    triage: {
      refresh: pick("triage-refresh"),
      error: pick("triage-error"),
      status: pick("triage-status"),
      filters: pick("triage-filters"),
      html: pick("triage-download-html"),
      csv: pick("triage-download-csv"),
      categories: pick("triage-categories"),
      failing: pick("triage-failing"),
      failingCount: pick("triage-failing-count"),
      flaky: pick("triage-flaky"),
      flakyCount: pick("triage-flaky-count"),
      groups: pick("triage-groups"),
      groupsCount: pick("triage-groups-count"),
    },
  };

  // The report filters as a query string, leaving out the empty ones.
  function reportQuery() {
    var filters = state.reportFilters;
    var params = new URLSearchParams();

    Object.keys(filters).forEach(function (key) {
      if (filters[key]) params.set(key, filters[key]);
    });

    return params.toString();
  }

  // A flow's name, from its id.
  function flowNameOf(flowId) {
    var flow = flowId ? findFlow(flowId) : null;

    return flow ? flowLabel(flow) : flowId || "unknown flow";
  }

  // A share as a person reads it: a slice that is there but rounds to 0%
  // says "<1%", not "0%".
  function shareText(part, total) {
    if (!total || !part) return "0%";
    var share = Math.round((part / total) * 100);
    return share === 0 ? "<1%" : share + "%";
  }

  // A percentage, or —.
  function percentText(value) {
    return Number.isFinite(value) ? value + "%" : "—";
  }

  // A new SVG element, with its attributes.
  function svgNode(tag, attributes, className) {
    var node = document.createElementNS(SVG_NS, tag);

    Object.keys(attributes || {}).forEach(function (name) {
      node.setAttribute(name, String(attributes[name]));
    });
    if (className) node.setAttribute("class", className);

    return node;
  }

  // Add a tooltip to an SVG element.
  function svgTitle(node, text) {
    var title = svgNode("title");
    title.textContent = text;
    node.appendChild(title);
    return node;
  }

  // SVG text at a point.
  function svgText(x, y, text, className, anchor) {
    var node = svgNode(
      "text",
      { x: x, y: y, "text-anchor": anchor || "start" },
      className || "chart-axis",
    );
    node.textContent = text;
    return node;
  }

  // An SVG chart of a given size, read out by its label.
  function chartSvg(width, height, label) {
    var svg = svgNode("svg", {
      viewBox: "0 0 " + width + " " + height,
      role: "img",
      "aria-label": label,
      focusable: "false",
    });
    svg.setAttribute("class", "chart-svg");
    return svg;
  }

  // Drawn at the width the chart actually has, so its text is real-size on a
  // phone and on a wide screen alike. A hidden panel has no width yet; it is
  // drawn again when its tab opens.
  function chartWidth(box, fallback) {
    var width = box && box.clientWidth;

    return width > 0
      ? Math.max(280, Math.min(1200, Math.round(width)))
      : fallback;
  }

  // A "nothing to show" line in place of a chart.
  function chartEmpty(box, text) {
    var note = el("p", "empty chart-empty", text);
    note.dataset.testid = "chart-empty";
    box.replaceChildren(note);
  }

  // A donut drawn as one circle per slice, each a dash of the ring's
  // circumference, offset by the slices before it. A legend beside it carries
  // the same numbers as text, so nothing is said by colour alone.
  function renderDonut(box, slices, centre, caption) {
    if (!box) return;

    // The total; with nothing to count, say so.
    var total = slices.reduce(function (sum, slice) {
      return sum + slice.value;
    }, 0);

    if (!total) {
      chartEmpty(box, "Nothing to count in this period.");
      return;
    }

    // The ring's size, and the chart.
    var radius = 54;
    var circumference = 2 * Math.PI * radius;
    var offset = 0;
    var svg = chartSvg(
      140,
      140,
      caption +
        ": " +
        slices
          .map(function (slice) {
            return slice.label + " " + slice.value;
          })
          .join(", "),
    );
    svg.setAttribute("class", "chart-svg donut");

    // The grey track under the slices.
    svg.appendChild(
      svgNode(
        "circle",
        { cx: 70, cy: 70, r: radius, fill: "none", "stroke-width": 18 },
        "donut-track",
      ),
    );

    // One arc per slice, each starting where the last one ended, with its share
    // as a tooltip.
    slices.forEach(function (slice) {
      if (!slice.value) return;

      var length = (slice.value / total) * circumference;
      var ring = svgNode(
        "circle",
        {
          cx: 70,
          cy: 70,
          r: radius,
          fill: "none",
          "stroke-width": 18,
          "stroke-dasharray":
            length.toFixed(2) + " " + (circumference - length).toFixed(2),
          "stroke-dashoffset": (-offset).toFixed(2),
          transform: "rotate(-90 70 70)",
        },
        "donut-slice " + slice.className,
      );
      svgTitle(
        ring,
        slice.label +
          ": " +
          slice.value +
          " (" +
          shareText(slice.value, total) +
          ")",
      );
      svg.appendChild(ring);
      offset += length;
    });

    // The number and caption in the middle.
    svg.appendChild(svgText(70, 70, centre, "donut-centre", "middle"));
    svg.appendChild(svgText(70, 88, caption, "donut-caption", "middle"));

    // The legend: a swatch, the label, and the count with its share.
    var legend = el("ul", "legend");
    slices.forEach(function (slice) {
      var item = el("li", "legend-item");
      item.dataset.testid = "legend-item";
      item.dataset.key = slice.key;
      var swatch = el("span", "swatch " + slice.className);
      swatch.setAttribute("aria-hidden", "true");
      item.appendChild(swatch);
      item.appendChild(el("span", "legend-label", slice.label));
      var figure = el(
        "span",
        "legend-value",
        slice.value + " · " + shareText(slice.value, total),
      );
      figure.dataset.testid = "legend-value";
      item.appendChild(figure);
      legend.appendChild(item);
    });

    // Put both in.
    box.replaceChildren(svg, legend);
  }

  // The x axis of every run-by-run chart: oldest on the left, one slot per
  // run, labelled by run number at a handful of places so labels never crowd.
  function xSlots(count, left, right) {
    var width = right - left;

    return function (index) {
      return count === 1
        ? left + width / 2
        : left + (width * index) / (count - 1);
    };
  }

  // A point's label on the chart: #number.
  function pointLabel(point) {
    return point.runNumber ? "#" + point.runNumber : "run";
  }

  // A point's tooltip: number, flow, time and value.
  function pointTitle(point, value) {
    return [
      pointLabel(point),
      flowNameOf(point.flowId),
      absoluteTime(point.at),
      value,
    ]
      .filter(Boolean)
      .join(" · ");
  }

  // A line chart of one value per run: grid lines, the area and line, a dot per
  // run with a tooltip, and some labels.
  function renderLine(box, points, options) {
    if (!box) return;

    // Only the runs that have the value.
    var usable = points.filter(function (point) {
      return Number.isFinite(options.value(point));
    });

    if (usable.length < 1) {
      chartEmpty(box, options.empty);
      return;
    }

    // The size, the margins, the scale, and the chart.
    var W = chartWidth(box, options.wide ? 1200 : 640);
    var H = W < 500 ? 200 : options.wide ? 260 : 220;
    var left = 44;
    var right = W - 16;
    var top = 16;
    var bottom = H - 30;
    var max =
      options.max || Math.max.apply(null, usable.map(options.value)) || 1;
    var x = xSlots(usable.length, left + 8, right - 8);
    var y = function (value) {
      return bottom - ((bottom - top) * value) / max;
    };
    var svg = chartSvg(W, H, options.label);

    // Three grid lines (0, half and the top), with their values.
    [0, 0.5, 1].forEach(function (share) {
      var value = max * share;
      svg.appendChild(
        svgNode(
          "line",
          { x1: left, x2: right, y1: y(value), y2: y(value) },
          "chart-grid-line",
        ),
      );
      svg.appendChild(
        svgText(
          left - 8,
          y(value) + 4,
          options.tick(value),
          "chart-axis",
          "end",
        ),
      );
    });

    // The line through the points.
    var path = usable
      .map(function (point, index) {
        return (
          (index ? "L" : "M") +
          x(index).toFixed(1) +
          " " +
          y(options.value(point)).toFixed(1)
        );
      })
      .join(" ");

    // With two or more points: the shaded area under it, and the line.
    if (usable.length > 1) {
      svg.appendChild(
        svgNode(
          "path",
          {
            d:
              path +
              " L" +
              x(usable.length - 1).toFixed(1) +
              " " +
              bottom +
              " L" +
              x(0).toFixed(1) +
              " " +
              bottom +
              " Z",
          },
          "chart-area " + options.className,
        ),
      );
      svg.appendChild(
        svgNode("path", { d: path }, "chart-line " + options.className),
      );
    }

    // Label at most 4 or 8 runs, plus the last.
    var labelEvery = Math.max(1, Math.ceil(usable.length / (W < 500 ? 4 : 8)));

    // A dot per run, with its tooltip, and its label when its turn comes.
    usable.forEach(function (point, index) {
      var dot = svgNode(
        "circle",
        { cx: x(index), cy: y(options.value(point)), r: 4 },
        "chart-dot " + options.className,
      );
      svgTitle(dot, pointTitle(point, options.tick(options.value(point))));
      svg.appendChild(dot);

      if (index % labelEvery === 0 || index === usable.length - 1) {
        svg.appendChild(
          svgText(x(index), H - 10, pointLabel(point), "chart-axis", "middle"),
        );
      }
    });

    box.replaceChildren(svg);
  }

  // A stacked bar per run: passed, failed, flaky and skipped tests.
  function renderStack(box, points, wide) {
    if (!box) return;

    // Only the runs with results.
    var usable = points.filter(function (point) {
      return Number.isFinite(point.passed);
    });

    if (!usable.length) {
      chartEmpty(box, "No run in this period has a results file to read.");
      return;
    }

    // The size, the margins, the tallest bar, and the scale.
    var W = chartWidth(box, wide ? 1200 : 640);
    var H = W < 500 ? 200 : wide ? 260 : 220;
    var left = 44;
    var right = W - 16;
    var top = 16;
    var bottom = H - 30;
    var max = Math.max.apply(
      null,
      usable.map(function (point) {
        return point.passed + point.failed + point.flaky + point.skipped;
      }),
    );
    var slot = (right - left) / usable.length;
    var barWidth = Math.max(4, Math.min(36, slot * 0.6));
    var svg = chartSvg(
      W,
      H,
      "Tests per run for " + usable.length + " runs, stacked by how they ended",
    );
    var scale = function (value) {
      return ((bottom - top) * value) / (max || 1);
    };

    // Three grid lines, with their values.
    [0, 0.5, 1].forEach(function (share) {
      var value = Math.round(max * share);
      var at = bottom - scale(value);
      svg.appendChild(
        svgNode(
          "line",
          { x1: left, x2: right, y1: at, y2: at },
          "chart-grid-line",
        ),
      );
      svg.appendChild(
        svgText(left - 8, at + 4, String(value), "chart-axis", "end"),
      );
    });

    // Label at most 4 or 8 runs, plus the last.
    var labelEvery = Math.max(1, Math.ceil(usable.length / (W < 500 ? 4 : 8)));

    // One bar per run.
    usable.forEach(function (point, index) {
      var cx = left + slot * index + slot / 2;
      var base = bottom;
      var group = svgNode("g", {}, "chart-bar");
      group.dataset.testid = "chart-bar";

      // A slice per result, stacked from the bottom.
      TEST_PARTS.forEach(function (part) {
        var value = point[part.key] || 0;
        if (!value) return;

        var height = Math.max(scale(value), 1.5);
        base -= height;
        group.appendChild(
          svgNode(
            "rect",
            {
              x: cx - barWidth / 2,
              y: base,
              width: barWidth,
              height: height,
              rx: 2,
            },
            "bar tone-" + part.tone,
          ),
        );
      });

      // The bar's tooltip, with every count.
      svgTitle(
        group,
        pointTitle(
          point,
          TEST_PARTS.map(function (part) {
            return (point[part.key] || 0) + " " + part.label.toLowerCase();
          }).join(", "),
        ),
      );
      svg.appendChild(group);

      if (index % labelEvery === 0 || index === usable.length - 1) {
        svg.appendChild(
          svgText(cx, H - 10, pointLabel(point), "chart-axis", "middle"),
        );
      }
    });

    // The legend.
    var legend = el("ul", "legend legend-row");
    TEST_PARTS.forEach(function (part) {
      var item = el("li", "legend-item");
      var swatch = el("span", "swatch tone-" + part.tone);
      swatch.setAttribute("aria-hidden", "true");
      item.appendChild(swatch);
      item.appendChild(el("span", "legend-label", part.label));
      legend.appendChild(item);
    });

    box.replaceChildren(svg, legend);
  }

  // Horizontal bars, longest first: for a few named things and their counts.
  function renderBars(box, items, empty) {
    if (!box) return;

    // Nothing: say so.
    if (!items.length) {
      chartEmpty(box, empty);
      return;
    }

    // The longest bar, and one row per item, scaled to it.
    var max = Math.max.apply(
      null,
      items.map(function (item) {
        return item.value;
      }),
    );
    var list = el("ul", "hbars");

    items.forEach(function (item) {
      var row = el("li", "hbar");
      row.dataset.testid = "hbar";
      row.appendChild(el("span", "hbar-label", item.label));
      var track = el("span", "hbar-track");
      var fill = el("span", "hbar-fill " + (item.className || "tone-bad"));
      // A width, set through the CSSOM: allowed under this page's CSP, which
      // refuses inline style attributes in markup but not script-set styles.
      fill.style.width =
        Math.max(2, Math.round((item.value / max) * 100)) + "%";
      track.appendChild(fill);
      row.appendChild(track);
      row.appendChild(el("span", "hbar-value", String(item.value)));
      list.appendChild(row);
    });

    box.replaceChildren(list);
  }

  // The colour slot for a series; the 8th is shared by the rest.
  function seriesClass(index) {
    return "series-" + Math.min(index, OTHER_SERIES);
  }

  // The report's categories, most common first.
  function rankedCategories(report) {
    return report.categories.slice().sort(function (a, b) {
      return b.count - a.count || a.label.localeCompare(b.label);
    });
  }

  // The Reports tab: the four tiles, then the charts.
  function renderReports() {
    var report = state.report;
    var d = reportDom.reports;

    // The filters, and the period.
    syncReportFilters(d.filters, report);
    setText(
      d.window,
      REPORT_WINDOW_WORDS[state.reportFilters.window] || "last 14 days",
    );

    if (!report) return;

    // The summary.
    var s = report.summary;
    var rated = s.rated || 0;

    // Pass rate (with the change on the period before), runs (with what went
    // wrong), tests, and the average time.
    setText(d.passRate, percentText(s.passRate));
    setText(
      d.passRateNote,
      rated
        ? countLabel(s.outcomes.passed, "run", "runs") +
            " of " +
            rated +
            " with a verdict" +
            (Number.isFinite(s.change)
              ? " · " +
                (s.change > 0 ? "up " : s.change < 0 ? "down " : "level, ") +
                (s.change ? Math.abs(s.change) + " points" : "") +
                " on the period before"
              : "")
        : "No run reached a verdict yet.",
    );
    setText(d.runs, String(s.runs));
    setText(
      d.runsNote,
      [
        s.outcomes.failed && s.outcomes.failed + " with failures",
        s.outcomes.infra && s.outcomes.infra + " pipeline problems",
        s.outcomes.cancelled && s.outcomes.cancelled + " cancelled",
      ]
        .filter(Boolean)
        .join(" · ") || "All of them passed.",
    );
    var testTotal =
      s.tests.passed + s.tests.failed + s.tests.flaky + s.tests.skipped;
    setText(d.tests, testTotal.toLocaleString());
    setText(
      d.testsNote,
      testTotal
        ? percentText(s.testPassRate) + " passed · " + s.tests.flaky + " flaky"
        : "No results files in this period.",
    );
    setText(
      d.duration,
      Number.isFinite(s.averageSeconds) ? clockText(s.averageSeconds) : "—",
    );
    setText(d.durationNote, "start to finish, cancelled runs left out");

    // A note when runs have no results file.
    setStatus(
      d.status,
      s.missingResults
        ? countLabel(s.missingResults, "run has", "runs have") +
            " no results file (expired or never written), so the test charts leave " +
            (s.missingResults === 1 ? "it" : "them") +
            " out."
        : "",
    );

    // Tests by result.
    renderDonut(
      d.outcomes,
      TEST_PARTS.map(function (part) {
        return {
          key: part.key,
          label: part.label,
          value: s.tests[part.key] || 0,
          className: "tone-" + part.tone,
        };
      }),
      percentText(s.testPassRate),
      "tests passed",
    );

    // Failures by category: the top 7, and the rest as Other.
    var failedTotal = report.categories.reduce(function (sum, category) {
      return sum + category.count;
    }, 0);
    var ranked = rankedCategories(report);
    var slices = ranked.slice(0, OTHER_SERIES).map(function (category, index) {
      return {
        key: category.id,
        label: category.label,
        value: category.count,
        className: seriesClass(index),
      };
    });
    var rest = ranked.slice(OTHER_SERIES);
    if (rest.length) {
      slices.push({
        key: "other",
        label:
          "Other (" +
          rest
            .map(function (category) {
              return category.label.toLowerCase();
            })
            .join(", ") +
          ")",
        value: rest.reduce(function (sum, category) {
          return sum + category.count;
        }, 0),
        className: seriesClass(OTHER_SERIES),
      });
    }
    renderDonut(
      d.categories,
      slices,
      String(failedTotal),
      failedTotal === 1 ? "failure" : "failures",
    );

    // Pass rate per run.
    renderLine(d.rate, report.series, {
      value: function (point) {
        return point.passRate;
      },
      max: 100,
      tick: function (value) {
        return Math.round(value) + "%";
      },
      className: "tone-ok",
      wide: true,
      label: "Share of tests passing in each run",
      empty: "No run in this period has a results file to read.",
    });

    // Tests per run, stacked.
    renderStack(d.stack, report.series, true);

    // Minutes per run, cancelled ones left out.
    renderLine(d.seconds, report.series, {
      value: function (point) {
        return Number.isFinite(point.seconds) && point.outcome !== "cancelled"
          ? Math.round((point.seconds / 60) * 10) / 10
          : NaN;
      },
      tick: function (value) {
        return Math.round(value * 10) / 10 + "m";
      },
      className: "tone-info",
      label: "How long each run took, in minutes",
      empty: "No finished run in this period.",
    });

    // Failures per flow.
    renderBars(
      d.flows,
      report.failuresByFlow.map(function (item) {
        return { label: flowNameOf(item.flowId), value: item.count };
      }),
      "No failed tests in this period.",
    );
  }

  // A category chip, in its series colour.
  function categoryChip(id, label, index) {
    var chip = el("span", "chip category-chip " + seriesClass(index));
    chip.dataset.testid = "category-chip";
    chip.dataset.category = id;
    chip.appendChild(el("span", "swatch " + seriesClass(index)));
    chip.appendChild(el("span", "", label));
    return chip;
  }

  // A category's colour slot, by its rank.
  function categoryIndex(report, id) {
    var found = -1;

    rankedCategories(report).forEach(function (category, index) {
      if (category.id === id) found = index;
    });

    return found < 0 ? OTHER_SERIES : found;
  }

  // The similar known problems for a failure: each one's kind, name, score,
  // meaning and detail.
  function similarList(hits) {
    var box = el("div", "similar");
    box.dataset.testid = "triage-similar";
    box.appendChild(el("p", "similar-head", "Similar known problems"));

    // None: say so.
    if (!hits || !hits.length) {
      box.appendChild(
        el("p", "similar-none", "Nothing in the notes matches this one."),
      );
      return box;
    }

    // One item per note.
    var list = el("ol", "similar-list");

    hits.forEach(function (hit) {
      var item = el("li", "similar-item");
      item.dataset.testid = "similar-item";
      item.dataset.note = hit.id;

      // Its kind, name and score.
      var head = el("p", "similar-title");
      head.appendChild(
        el(
          "span",
          "chip " + (hit.kind === "fault" ? "tone-warn" : "tone-info"),
          hit.kind === "fault" ? "Planted bug" : "Failure kind",
        ),
      );
      head.appendChild(el("span", "similar-name", hit.title));
      var score = el("span", "similar-score", "score " + hit.score);
      score.title =
        "BM25 keyword score: higher means more of the failure's rarer words appear in this note.";
      head.appendChild(score);
      item.appendChild(head);
      item.appendChild(el("p", "similar-meaning", hit.meaning));
      if (hit.detail) item.appendChild(el("p", "similar-detail", hit.detail));
      list.appendChild(item);
    });

    box.appendChild(list);
    return box;
  }

  // file:line.
  function whereText(item) {
    return [firstString(item.file), item.line ? ":" + item.line : ""].join("");
  }

  // A line when a list is empty.
  function triageEmpty(list, text) {
    var item = el("li", "empty triage-empty", text);
    item.dataset.testid = "triage-empty";
    list.replaceChildren(item);
  }

  // The Triage tab: filters, download links, the categories, then the failing
  // tests, the flaky tests and the common errors.
  function renderTriage() {
    var report = state.report;
    var d = reportDom.triage;

    syncReportFilters(d.filters, report);

    // The download links, with the same filters.
    var query = reportQuery();
    d.html.href =
      "/api/reports/download?format=html" + (query ? "&" + query : "");
    d.csv.href =
      "/api/reports/download?format=csv" + (query ? "&" + query : "");

    if (!report) return;

    // The kinds of failure in this period, with their counts.
    d.categories.replaceChildren();
    rankedCategories(report).forEach(function (category, index) {
      var chip = categoryChip(category.id, category.label, index);
      chip.appendChild(el("span", "chip-num", String(category.count)));
      chip.title = category.meaning;
      d.categories.appendChild(chip);
    });

    // Each category's fix, by its id.
    var fixes = {};
    report.categories.forEach(function (category) {
      fixes[category.id] = category.fix;
    });

    // The failing tests: none, or a fold-out each.
    setText(
      d.failingCount,
      countLabel(report.mostFailing.length, "test", "tests"),
    );
    if (!report.mostFailing.length) {
      triageEmpty(d.failing, "No test failed in this period.");
    } else {
      d.failing.replaceChildren();
      report.mostFailing.forEach(function (test) {
        // Its fold-out: how many runs it failed in, its title, where and when,
        // and its category.
        var item = el("li", "triage-item");
        item.dataset.testid = "triage-test";
        var details = el("details", "triage-details");
        var summary = el("summary", "triage-summary");

        var runs = el("span", "triage-count tone-bad", String(test.runsFailed));
        runs.title = "Runs it failed in";
        runs.dataset.testid = "triage-runs-failed";
        summary.appendChild(runs);

        var text = el("span", "triage-text");
        text.appendChild(el("span", "triage-title", test.title));
        text.appendChild(
          el(
            "span",
            "triage-meta",
            whereText(test) +
              " · failed in " +
              countLabel(test.runsFailed, "run", "runs") +
              " · last " +
              relativeTime(test.lastAt),
          ),
        );
        summary.appendChild(text);
        summary.appendChild(
          categoryChip(
            test.category,
            test.categoryLabel,
            categoryIndex(report, test.category),
          ),
        );
        details.appendChild(summary);

        // Inside: the error, the fix, and the similar problems.
        var body = el("div", "triage-body");
        if (test.message) {
          var pre = el("pre", "failure-message");
          pre.textContent = test.message;
          body.appendChild(pre);
        }
        // Where to look, for its category.
        if (fixes[test.category]) {
          var look = el("p", "triage-fix");
          look.appendChild(el("strong", "", "Where to look: "));
          look.appendChild(document.createTextNode(fixes[test.category]));
          body.appendChild(look);
        }
        body.appendChild(similarList(test.similar));
        details.appendChild(body);
        item.appendChild(details);
        d.failing.appendChild(item);
      });
    }

    // The flaky tests: none, or a fold-out each with what the failed attempt
    // said.
    setText(d.flakyCount, countLabel(report.flaky.length, "test", "tests"));
    if (!report.flaky.length) {
      triageEmpty(d.flaky, "No test was flaky in this period.");
    } else {
      d.flaky.replaceChildren();
      report.flaky.forEach(function (test) {
        // Its fold-out: the runs it was flaky in, its title, where and when.
        var item = el("li", "triage-item");
        item.dataset.testid = "triage-flaky-item";
        var details = el("details", "triage-details");
        var summary = el("summary", "triage-summary");
        var runs = el("span", "triage-count tone-warn", String(test.runsFlaky));
        runs.title = "Runs it was flaky in";
        summary.appendChild(runs);
        var text = el("span", "triage-text");
        text.appendChild(el("span", "triage-title", test.title));
        text.appendChild(
          el(
            "span",
            "triage-meta",
            whereText(test) +
              " · flaky in " +
              countLabel(test.runsFlaky, "run", "runs") +
              " · last " +
              relativeTime(test.lastAt),
          ),
        );
        summary.appendChild(text);
        details.appendChild(summary);
        // What the failed attempt said.
        if (test.message) {
          var pre = el("pre", "failure-message");
          pre.textContent = test.message;
          var body = el("div", "triage-body");
          body.appendChild(
            el("p", "triage-fix", "What the failed attempt said:"),
          );
          body.appendChild(pre);
          details.appendChild(body);
        }
        item.appendChild(details);
        d.flaky.appendChild(item);
      });
    }

    // The common errors: none, or a row each with its count, the error, an
    // example test and its category.
    setText(d.groupsCount, countLabel(report.groups.length, "group", "groups"));
    if (!report.groups.length) {
      triageEmpty(d.groups, "Nothing to group in this period.");
    } else {
      d.groups.replaceChildren();
      report.groups.forEach(function (group) {
        // Its row.
        var item = el("li", "triage-item triage-group");
        item.dataset.testid = "triage-group";
        var head = el("div", "triage-summary is-static");
        var count = el("span", "triage-count tone-bad", String(group.count));
        count.title = "Failures with this error";
        head.appendChild(count);
        var text = el("span", "triage-text");
        var signature = el("code", "triage-signature", group.signature);
        text.appendChild(signature);
        text.appendChild(
          el(
            "span",
            "triage-meta",
            countLabel(group.tests, "test", "tests") +
              " · e.g. " +
              group.example.title,
          ),
        );
        head.appendChild(text);
        head.appendChild(
          categoryChip(
            group.category,
            group.categoryLabel,
            categoryIndex(report, group.category),
          ),
        );
        item.appendChild(head);
        d.groups.appendChild(item);
      });
    }
  }

  // Both tabs carry the same four menus. Their options come from the report
  // (the flows and people seen in the period), and the current choice is kept
  // even when the new period no longer contains it, so a filter never
  // silently resets under somebody.
  function syncReportFilters(bar, report) {
    if (!bar) return;

    // Each filter dropdown: the flows or people seen in the report, keeping the
    // one picked.
    bar.querySelectorAll("select[data-filter]").forEach(function (select) {
      var key = select.dataset.filter;
      var current = state.reportFilters[key] || "";

      // Flows and people come from the report.
      if ((key === "flow" || key === "actor") && report) {
        var values =
          (report.options &&
            report.options[key === "flow" ? "flows" : "actors"]) ||
          [];
        if (current && values.indexOf(current) === -1)
          values = values.concat(current);

        // Keep the first option (All), then one per value.
        var first = select.options[0];
        select.replaceChildren(first);
        values.forEach(function (value) {
          var option = el(
            "option",
            "",
            key === "flow" ? flowNameOf(value) : value,
          );
          option.value = value;
          select.appendChild(option);
        });
      }

      // Show the one picked.
      select.value = current;
    });
  }

  // A changed filter reloads the report.
  function onReportFilterChange(event) {
    var select = event.target.closest("select[data-filter]");
    if (!select) return;

    state.reportFilters[select.dataset.filter] = select.value;
    loadReport({ quiet: false });
  }

  // Redraw both tabs.
  function renderReportViews() {
    renderReports();
    renderTriage();
  }

  // Fetch the report for the filters; only the newest request counts.
  function loadReport(options) {
    // Quiet or not, the session epoch, this request's ticket, and where to say
    // it is loading.
    var quiet = Boolean(options && options.quiet);
    var epoch = state.epoch;
    var ticket = (state.reportTicket += 1);
    var statuses = [reportDom.reports.status, reportDom.triage.status];

    // A cold report reads up to twenty results files; say so rather than
    // leave a quiet page that looks finished.
    if (!state.report || !quiet) {
      statuses.forEach(function (node) {
        setStatus(node, "Reading the results of recent runs…");
      });
    }

    // Ask the server.
    return api("/api/reports?" + reportQuery()).then(
      function (payload) {
        // A newer filter choice may have landed first; only the latest counts.
        if (stale(epoch) || ticket !== state.reportTicket) return;

        // Keep it, show any error, and redraw.
        state.report = payload || null;
        state.loaded.reports = true;

        var error = firstString(payload && payload.error);
        setText(reportDom.reports.error, error);
        setText(reportDom.triage.error, error);
        statuses.forEach(function (node) {
          setStatus(node, "");
        });
        renderReportViews();
      },
      function (error) {
        // A lost session goes back to sign-in; other errors are shown.
        if (isSessionLoss(error)) {
          handleSessionLoss();
          return;
        }
        if (stale(epoch) || ticket !== state.reportTicket) return;

        // Clear the loading line, show the error, and redraw.
        statuses.forEach(function (node) {
          setStatus(node, "");
        });
        setText(reportDom.reports.error, error.message);
        setText(reportDom.triage.error, error.message);
        renderReportViews();
      },
    );
  }

  // Fetch the dashboard: stats, flow counts, and whether runs can start.
  function loadDashboard(options) {
    var quiet = Boolean(options && options.quiet);
    var epoch = state.epoch;

    return api("/api/dashboard").then(
      function (payload) {
        if (stale(epoch)) return;

        // Keep it.
        state.dashboard = payload || null;
        state.dispatch = (payload && payload.dispatch) || state.dispatch;
        state.loaded.dashboard = true;

        // A 200 is not the same as good news. getStats() puts its diagnosis in
        // stats.error and fills the counters with zeros, and this handler used
        // to clear the error region and render them - so a rate limit or a
        // wrong TR_REPO produced a confident, empty dashboard while the History
        // tab reported the same failure honestly.
        var stats = payload ? payload.stats : null;

        // Show any stats error, and redraw.
        setText(dom.dashboardError, firstString(stats && stats.error));
        renderDispatch();
        renderDashboard();
      },
      function (error) {
        // A lost session goes back to sign-in; otherwise show the error.
        if (isSessionLoss(error)) {
          handleSessionLoss();
          return;
        }
        if (stale(epoch)) return;

        // A failed refresh leaves the last good numbers on screen; only the
        // message is new.
        setText(dom.dashboardError, error.message);
        if (!quiet) renderDashboard();
      },
    );
  }

  // Fetch the flow catalog, with the environments and whether runs can start.
  function loadFlows(options) {
    var quiet = Boolean(options && options.quiet);
    var epoch = state.epoch;

    return api("/api/flows").then(
      function (payload) {
        if (stale(epoch)) return;

        // Keep it all.
        state.flows = Array.isArray(payload.flows) ? payload.flows : [];
        state.totals = payload.totals || null;
        state.source = firstString(payload.source);
        state.dispatch = payload.dispatch || null;
        state.environments = payload.environments || null;
        state.flowsError = firstString(payload.error);
        state.loaded.flows = true;

        // Redraw everything that shows flows.
        renderDispatch();
        renderEnvironments();
        renderFlows();
        renderQuickRuns();
        if (state.loaded.history) renderHistory();
        // The Running now line names its runs from the catalog too.
        renderLiveRuns();
        setFlowsError(state.flowsError);
      },
      function (error) {
        // A lost session goes back to sign-in.
        if (isSessionLoss(error)) {
          handleSessionLoss();
          return;
        }
        if (stale(epoch)) return;

        // Quiet means "do not throw away a catalog we already have" - it never
        // meant "say nothing". The Dashboard loads the catalog quietly, and a
        // quiet failure used to leave loaded.flows false with nothing
        // re-rendered, so the Quick run panel sat on "Loading the catalog…"
        // indefinitely: no error, no retry, no way to tell it apart from a slow
        // request. Now the rows either stay or the panel explains itself.
        if (!quiet) state.flows = [];

        // Keep the error, and redraw.
        state.flowsError = error.message;

        renderFlows();
        renderQuickRuns();
        setFlowsError(state.flowsError);
      },
    );
  }

  // Show or hide the flow-list error.
  function setFlowsError(message) {
    setText(dom.flowsError, message || "");
    show(dom.flowsError, Boolean(message));
  }

  // Fetch the latest runs.
  function loadRuns(options) {
    var quiet = Boolean(options && options.quiet);
    // In the background: a refresh for the Running now line on a tab that
    // shows no runs of its own.
    var background = Boolean(options && options.background);
    var epoch = state.epoch;

    return api("/api/runs?limit=" + HISTORY_LIMIT).then(
      function (payload) {
        // The response that made sign-out leak: a poll tick or a Refresh landing
        // after resetRunnerState() refilled state.runs and set loaded.history,
        // and the next person to sign in saw the previous session's runs as
        // current until somebody pressed Refresh.
        if (stale(epoch)) return;

        // Keep them, and reset the failure count.
        var runs = Array.isArray(payload.runs) ? payload.runs : [];
        // Which runs were going before this answer, to see if any started or
        // ended.
        var liveBefore = liveSignature(state.runs);

        state.runs = runs;
        state.pollFailures = 0;
        state.loaded.history = true;

        // Once a real run shows up (or the list settles), the grace period for
        // a just-dispatched run has done its job.
        if (state.awaitingRunSince && runs.some(isActiveRun)) {
          state.awaitingRunSince = 0;
        }

        // Redraw the history, and the flow facts that show last runs.
        renderHistory();

        // The picker and the suites show how each flow went last time, which
        // this list is the source of. In the background they are redrawn only
        // when a run started or ended: redrawing the picker every five seconds
        // would take the keyboard focus and the scroll from somebody choosing
        // a flow on the Run tab.
        var changed = liveSignature(runs) !== liveBefore;

        if (state.loaded.flows && (!background || changed)) {
          renderFlows();
          renderQuickRuns();
        }
      },
      function (error) {
        // A lost session goes back to sign-in.
        if (isSessionLoss(error)) {
          handleSessionLoss();
          return;
        }
        if (stale(epoch)) return;

        // Count the failure; after 3 quiet ones, refreshing stops and says so.
        state.pollFailures += 1;

        // A background refresh that fails should not wipe the last good list;
        // say so once we have stopped trying, and stay quiet before that.
        if (!quiet) {
          setStatus(dom.historyStatus, error.message, "bad");
        } else if (state.pollFailures >= MAX_POLL_FAILURES) {
          setStatus(
            dom.historyStatus,
            "Auto-refresh stopped: " + error.message + " Use Refresh to retry.",
            "bad",
          );
        }
      },
    );
  }

  // Fetch the accounts (admin only).
  function loadUsers(options) {
    var quiet = Boolean(options && options.quiet);
    var epoch = state.epoch;

    // Signed out: nothing.
    if (state.screen !== "runner") return Promise.resolve();

    return api("/api/users").then(
      function (payload) {
        // Usernames and who is online are the most sensitive thing this page
        // renders, so a response from a session that has ended is dropped like
        // any other - it must never repaint the table after sign-out.
        if (stale(epoch)) return;

        // Keep them, with how sign-up works.
        state.users = Array.isArray(payload.users) ? payload.users : [];
        state.signupMode = firstString(payload.signupMode);
        state.inviteCodeSet = payload.inviteCodeSet === true;
        state.loaded.users = true;

        // Clear any error, and redraw.
        setText(dom.usersError, "");
        renderUsers();
      },
      function (error) {
        // A lost session goes back to sign-in; otherwise show the error.
        if (isSessionLoss(error)) {
          handleSessionLoss();
          return;
        }
        if (stale(epoch)) return;

        // A 403 here means this account was demoted since sign-in. The
        // server's own wording explains that better than a guess would.
        setText(dom.usersError, error.message);
        if (!quiet) renderUsers();
      },
    );
  }

  // Where runs go, where the flows came from, stub mode, and why runs are
  // blocked.
  function renderDispatch() {
    var dispatch = state.dispatch || {};

    // Repository, branch, workflow and flow source.
    setReadout(dom.dispatchRepo, firstString(dispatch.repo));
    setReadout(dom.dispatchRef, firstString(dispatch.ref));
    setReadout(dom.dispatchWorkflow, firstString(dispatch.workflowFile));
    setReadout(dom.flowsSource, state.source);

    // The reasons, and whether runs are blocked.
    var reasons = Array.isArray(dispatch.reasons) ? dispatch.reasons : [];
    var blocked = dispatchBlocked();

    // The stub banner, and the blocked banner.
    show(dom.dispatchStub, dispatch.stub === true);
    show(dom.dispatchBanner, blocked);

    // Not blocked: no reasons; blocked: the reasons, or a line saying none were
    // given.
    if (!blocked) {
      if (dom.dispatchReasons) dom.dispatchReasons.replaceChildren();
    } else {
      var list = document.createDocumentFragment();

      if (!reasons.length) {
        list.appendChild(
          el("li", null, "The server did not say why. Check its logs."),
        );
      } else {
        reasons.forEach(function (reason) {
          list.appendChild(el("li", null, String(reason)));
        });
      }

      dom.dispatchReasons.replaceChildren(list);
    }

    // The Run buttons have to agree with the banner the moment it appears.
    paintRunButtons();
  }

  // The signed-in user, their role, and how long a session lasts.
  function renderSession() {
    var session = state.session || {};

    // The name.
    setText(dom.sessionUsername, firstString(session.username) || "unknown");

    // The role, marked for an admin.
    var role = firstString(session.role) || "user";
    setText(dom.sessionRole, role);
    if (dom.sessionRole) {
      dom.sessionRole.classList.toggle("is-admin", role === "admin");
    }

    // The session length, in hours.
    var hours = Number(session.sessionHours);
    setText(
      dom.footerSession,
      Number.isFinite(hours) && hours > 0
        ? "Session length: " + hours + "h of inactivity"
        : "Session length: set by the server",
    );
  }

  // Called after a successful login or signup, and on boot when the cookie is
  // already valid.
  function enterRunner() {
    // Check the session; when signed in, draw the runner and open the last tab.
    return loadSession().then(function (session) {
      // Not accepted: back to sign-in.
      if (!session || !session.authenticated) {
        renderAuth();
        showScreen("auth");
        setText(
          dom.authNote,
          "The server did not accept that session. Try signing in again.",
        );
        return null;
      }

      // Draw the user, the tabs, and the runner screen.
      renderSession();
      renderTabs();
      resetPollBudget();
      showScreen("runner");

      // Restored last. The address wins: a refresh, a new tab or a link
      // (signed in just now or not) lands on the screen or run it names.
      // Without one, the tab last open in this browser tab. A "users" from an
      // earlier admin session falls back to Dashboard, because setTab only
      // accepts a tab this role actually has.
      openAddress(addressRoute(), storedTab() || "dashboard");

      return null;
    });
  }

  // ─────────────────────────────── events ───────────────────────────────

  function wire() {
    // Sign-in, sign-up and sign-out.
    dom.tabSignin.addEventListener("click", function () {
      setAuthTab("signin");
    });
    dom.tabSignup.addEventListener("click", function () {
      setAuthTab("signup");
    });
    dom.signinForm.addEventListener("submit", onSignin);
    dom.signupForm.addEventListener("submit", onSignup);
    dom.signout.addEventListener("click", onSignout);

    // Both toggles are static markup, so one pass at startup is enough: no
    // delegation, and no re-wiring when showScreen swaps a screen.
    [dom.themeToggle, dom.themeToggleAuth].forEach(function (button) {
      if (button) button.addEventListener("click", cycleTheme);
    });

    // The tab bar.
    dom.tabbar.addEventListener("click", onTabbarClick);
    dom.tabbar.addEventListener("keydown", onTabbarKeydown);

    // Back, Forward, a typed address and the Running now line's links. Both
    // events, because pushState fires neither and a typed "#/…" fires both in
    // some browsers and only hashchange in others; onAddressChange ignores
    // the second.
    window.addEventListener("popstate", onAddressChange);
    window.addEventListener("hashchange", onAddressChange);

    // Dashboard Refresh.
    dom.dashboardRefresh.addEventListener("click", function () {
      submitting(dom.dashboardRefresh, true, "…");
      Promise.all([
        loadDashboard({ quiet: false }),
        loadFlows({ quiet: true }),
      ]).then(function () {
        submitting(dom.dashboardRefresh, false);
      });
    });

    // Quick runs, and recent runs.
    dom.quickRuns.addEventListener("click", onQuickRunClick);
    dom.recentRuns.addEventListener("click", onRecentRunsClick);

    // The options form exists for labels, autofill and Enter handling; there
    // is nothing to submit, and an accidental Enter must not reload the page.
    dom.optionsForm.addEventListener("submit", function (event) {
      event.preventDefault();
    });
    dom.optionsForm.addEventListener("change", persistOptions);
    dom.targetUrl.addEventListener("blur", persistOptions);
    dom.reason.addEventListener("input", updateReasonCount);
    dom.optionsReset.addEventListener("click", resetOptions);

    // Flow list Refresh.
    dom.flowsRefresh.addEventListener("click", function () {
      submitting(dom.flowsRefresh, true, "…");
      loadFlows({ quiet: false }).then(function () {
        submitting(dom.flowsRefresh, false);
      });
    });

    // The flow filter; Escape clears it.
    dom.flowFilter.addEventListener("input", function (event) {
      state.filter = event.target.value;
      renderFlows();
    });
    dom.flowFilter.addEventListener("keydown", function (event) {
      if (event.key !== "Escape" || !event.target.value) return;
      event.target.value = "";
      state.filter = "";
      renderFlows();
    });

    // Run buttons, and level buttons.
    dom.flowList.addEventListener("click", onFlowListClick);
    dom.pickerLevels.addEventListener("click", onLevelClick);

    // The two dropdowns.
    dom.flowPick.addEventListener("change", onPickChange);
    dom.flowSection.addEventListener("change", onSectionChange);

    // The environment's hints.
    dom.environment.addEventListener("change", updateEnvironmentHints);

    // History filter and search.
    dom.historyFilter.addEventListener("change", function (event) {
      state.historyFilter = event.target.value;
      renderHistory();
    });
    dom.historySearch.addEventListener("input", function (event) {
      state.historySearch = event.target.value;
      renderHistory();
    });

    // The run page's buttons.
    dom.runViewBack.addEventListener("click", closeRunView);
    dom.runViewCancel.addEventListener("click", function () {
      if (state.view) cancelRun(state.view, "view");
    });
    dom.runViewRerun.addEventListener("click", function () {
      if (state.view) rerunFrom(state.view, "view");
    });
    dom.runViewLogs.addEventListener("click", onRunViewLogsClick);

    // The confirm dialog.
    dom.confirmStart.addEventListener("click", onConfirmStart);
    dom.confirmCancel.addEventListener("click", closeConfirm);
    dom.confirm.addEventListener("close", function () {
      state.confirm = null;
    });

    // History Refresh.
    dom.historyRefresh.addEventListener("click", function () {
      submitting(dom.historyRefresh, true, "…");
      resetPollBudget();
      loadRuns({ quiet: false }).then(function () {
        submitting(dom.historyRefresh, false);
        schedulePolling();
      });
    });

    // History row buttons.
    dom.historyBody.addEventListener("click", onHistoryBodyClick);

    // Users Refresh.
    dom.usersRefresh.addEventListener("click", function () {
      submitting(dom.usersRefresh, true, "…");
      state.pendingDelete = "";
      loadUsers({ quiet: false }).then(function () {
        submitting(dom.usersRefresh, false);
      });
    });

    // Users row buttons.
    dom.usersBody.addEventListener("click", onUsersBodyClick);

    // Reports and Triage: filters and Refresh.
    [reportDom.reports, reportDom.triage].forEach(function (panel) {
      panel.filters.addEventListener("change", onReportFilterChange);
      panel.refresh.addEventListener("click", function () {
        submitting(panel.refresh, true, "…");
        loadReport({ quiet: false }).then(function () {
          submitting(panel.refresh, false);
        });
      });
    });

    // A background tab must not keep hammering the API. Re-check on the way
    // back so a returning operator gets a fresh list immediately.
    document.addEventListener("visibilitychange", function () {
      // Hidden: stop refreshing.
      if (document.hidden) {
        stopPolling();
        return;
      }

      // Not on the runner: nothing more.
      if (state.screen !== "runner") return;

      // Start the refresh budget again.
      resetPollBudget();

      // On a tab without runs, just plan the refresh.
      if (state.tab !== "history" && state.tab !== "dashboard") {
        schedulePolling();
        return;
      }

      // Otherwise refresh now, then plan the next one.
      var back =
        state.tab === "dashboard"
          ? loadDashboard({ quiet: true })
          : loadRuns({ quiet: true });

      back.then(function () {
        schedulePolling();
      });
    });

    // The boot screen's Retry.
    dom.bootRetry.addEventListener("click", boot);

    // Timers survive a page-hide on some browsers; make the intent explicit.
    window.addEventListener("pagehide", stopPolling);
  }

  // ──────────────────────────────── boot ────────────────────────────────

  function boot() {
    // Show the boot screen.
    show(dom.bootFault, false);
    setText(dom.bootMessage, "Establishing session…");
    showScreen("boot");

    // Signed in: open the runner; otherwise the sign-in screen; a failure shows
    // Retry.
    loadSession()
      .then(function (session) {
        if (session && session.authenticated) return enterRunner();

        // Not signed in: the sign-in screen.
        renderAuth();
        showScreen("auth");
        if (dom.signinUsername) dom.signinUsername.focus();
        return null;
      })
      .catch(function (error) {
        // Boot is the one place with nothing to fall back to: no session, no
        // catalog, nothing on screen. Say what happened and offer a retry.
        showScreen("boot");
        setText(dom.bootMessage, "Could not start.");
        setText(dom.bootError, error.message);
        show(dom.bootFault, true);
      });
  }

  // Start: wire the page, the theme, the saved options, then boot.
  wire();
  // The attribute was set before this file finished parsing; the buttons could
  // not be, because they had not been reached yet.
  paintTheme(themeMode);
  restoreOptions();
  renderEnvironments();
  updateReasonCount();
  renderOptionsSummary();
  boot();
})();
