import type { Locale } from "./locales";
import type { PaletteId } from "./palettes";

export interface Messages {
  language: string;
  theme: string;
  themeLight: string;
  themeDark: string;
  themeSection: string;
  themeIntro: string;
  themeCurrent: string;
  themePreviewLabel: string;
  themeSave: string;
  themeCancel: string;
  themeSaved: string;
  themeSaveFailed: string;
  themeUnsavedTitle: string;
  themeUnsavedMessage: string;
  themeStay: string;
  themeDiscard: string;
  themePreviewDish: string;
  themePreviewNote: string;
  themePreviewGuest: string;
  themePreviewAssistant: string;
  themePreviewAdd: string;
  themeStatusOpen: string;
  themeStatusPaid: string;
  themeNames: Record<PaletteId, string>;
  brand: string;
  common: {
    table: string;
    tableWithLabel: (label: string) => string;
    working: string;
  };
  device: {
    connectFailed: string;
    notSeeded: string;
  };
  manager: {
    connecting: string;
    welcome: string;
    welcomeSub: string;
    signInSub: string;
    email: string;
    password: string;
    startShift: string;
    signingIn: string;
    inactiveManager: string;
    inactiveProfile: string;
    missingAssignment: string;
    unsupportedRole: string;
    enterEmailFirst: string;
    resetFailed: string;
    profileFailed: string;
    signInFailed: string;
    greeting: (name: string) => string;
    live: string;
    reconnecting: string;
    offline: string;
    queueViewsAria: string;
    actionFailed: string;
  };
  guest: {
    loadingApp: string;
    loadingAuth: string;
    loadingJoin: string;
    loadingMenu: string;
    invalidToken: string;
    revokedToken: string;
    disabledToken: string;
    orderingDisabled: string;
    tableUnavailable: string;
    tableNotOpen: string;
    network: string;
    authFailed: string;
    menuFailed: string;
    emptyMenu: string;
    assistantUnavailable: string;
    retry: string;
    connected: string;
    menuTitle: string;
    askPlaceholder: string;
    chatPlaceholder: string;
    chatPlaceholderVoice: string;
    send: string;
    thinking: string;
    assistantError: string;
    unavailableItem: string;
    menuUnknown: string;
    orderingLater: string;
    closeChat: string;
    openChat: string;
    sessionClosed: string;
    textMode: string;
    voiceMode: string;
    addToOrder: string;
    adding: string;
    yourOrder: string;
    orderEmpty: string;
    unsentCart: string;
    submitOrder: string;
    submittingOrder: string;
    tableBill: string;
    billFigureTotal: (amount: string) => string;
    billFigurePaid: (amount: string) => string;
    billFigureLeft: (amount: string) => string;
    selectDiner: (name: string) => string;
    payMyShare: string;
    payForOthers: string;
    payRemainingBalance: (amount: string) => string;
    payChosen: (amount: string) => string;
    payHeading: (amount: string, scope: string) => string;
    payScopeMine: string;
    payScopeSelection: string;
    payScopeRemainder: string;
    callRunnerCash: (amount: string) => string;
    preparation: string;
    payThis: string;
    selectToSplit: string;
    splitBillTitle: string;
    saveSplitBill: string;
    savedSplitBill: string;
    demoPay: string;
    demoPayTitle: string;
    demoPayNote: string;
    demoPayRemaining: string;
    demoPaid: string;
    visitEnded: string;
    receiptTitle: string;
    receiptMethod: (last4: string) => string;
    receiptOthers: string;
    receiptOpenBill: string;
    receiptTablePaid: string;
    cancelHold: string;
    cash: string;
    billOpen: string;
    billReserved: string;
    billWaiting: string;
    billPaid: string;
    cashWaiting: string;
    cancelCash: string;
    orderFailed: string;
    billUnavailable: string;
    voiceFailed: string;
    voiceInsecure: string;
    voicePhone: (url: string) => string;
    chooseOptions: string;
    quantity: string;
    options: string;
    browseMenu: string;
    spotlightTitle: string;
    backToMenu: string;
    navChat: string;
    navMenu: string;
    navTable: string;
    navBill: string;
    searchDishes: string;
    clearSearch: string;
    serviceRequests: string;
    serviceHelp: string;
    serviceCutlery: string;
    serviceNapkins: string;
    serviceWater: string;
    serviceStaff: string;
    serviceTakeaway: string;
    serviceHighChair: string;
    serviceBill: string;
    serviceMissing: string;
    serviceReturn: string;
    serviceOther: string;
    serviceSomethingElse: string;
    serviceMineEmpty: string;
    serviceOtherNote: string;
    serviceSendNote: string;
    serviceNoteLabel: string;
    serviceSubmit: string;
    serviceNew: string;
    serviceMineCount: (count: number) => string;
    serviceBillRequest: string;
    serviceReport: string;
    serviceMine: string;
    serviceSent: string;
    serviceDone: string;
    serviceCancel: string;
    serviceJustNow: string;
    serviceMinutesAgo: (count: number) => string;
    serviceFailed: string;
    serviceBack: string;
    vegVegan: string;
    hideAllergens: string;
    allergenPickerTitle: string;
    allergenPickerNote: string;
    allergenFilterHint: string;
    allergensUnverified: string;
    allergensPartial: string;
    dishAllergens: (names: string) => string;
    hideAllergensUnsafe: string;
    billNotCharged: string;
    shareAskPrompt: string;
    allocationShare: (name: string, amount: string) => string;
    add: string;
    reviewOrder: string;
    cartEmptyBar: string;
    cartSummary: (count: number, total: string) => string;
    onlyLeft: (count: number) => string;
    noDishesMatch: string;
    decreaseQuantity: string;
    increaseQuantity: string;
    allergyFlag: string;
    allergyFlagNotice: string;
    dishDetails: string;
    requiredChoice: (count: number) => string;
    requiredChoiceRange: (min: number, max: number) => string;
    optionalChoice: string;
    askGaia: string;
    askGaiaPrompt: (name: string) => string;
    forTheTable: string;
    kitchenNote: string;
    kitchenNoteLabel: string;
    addToOrderPriced: (price: string) => string;
    updateDish: string;
    updateDishPriced: (price: string) => string;
    chooseRequired: string;
    optionLimit: string;
    dishOutOfStock: string;
    editDish: string;
    removeDish: string;
    allergyFlagDetail: string;
    allergyFlagAuto: string;
    allergyAllergens: string;
    allergyTextLabel: string;
    allergyTextHint: string;
    addedDish: (name: string) => string;
    addedForTable: (name: string) => string;
    removedDish: (name: string) => string;
    updatedDishQuantity: (name: string, quantity: number) => string;
    updatedDish: (name: string) => string;
    drinkTiming: string;
    whichDrink: string;
    drinkTimingEach: string;
    drinkTimingAll: string;
    drinkNow: string;
    drinkWithStarters: string;
    drinkWithMains: string;
    filters: string;
    allergenLabels: {
      sesame: string;
      gluten: string;
      egg: string;
      milk: string;
      fish: string;
      soy: string;
      "tree-nuts": string;
      nuts: string;
      peanut: string;
      peanuts: string;
      shellfish: string;
      celery: string;
      mustard: string;
      lupin: string;
      molluscs: string;
      sulphites: string;
      wheat: string;
    };
    dietaryLabels: {
      vegan: string;
      vegetarian: string;
      "gluten-free": string;
      dairy: string;
      fish: string;
      pescatarian: string;
    };
    tableView: {
      loading: string;
      unavailable: string;
      retry: string;
      empty: string;
      guestFallback: string;
      courseStarter: string;
      courseMain: string;
      courseDessert: string;
      waitingConfirm: string;
      sentToStation: (station: string) => string;
      startersKitchen: string;
      startersConfirm: string;
      startersConfirmNote: string;
      mainsKitchen: string;
      dessertKitchen: string;
      participants: string;
      sharedTitle: string;
      sharedEmpty: string;
      addShared: string;
      addingShared: string;
      cancelShared: string;
      sharedAdded: string;
      statusChoosing: string;
      statusConfirmed: string;
      statusSent: string;
      statusReady: string;
      statusServed: string;
      dishHeld: string;
      dishPending: string;
      dishProgress: string;
      dishReady: string;
      dishServed: string;
      dishCancelled: string;
      waitingForTiming: string;
      approvalPending: string;
      alcoholHold: string;
      allergy: (names: string) => string;
      allergyReview: (names: string) => string;
      allergyFlag: string;
      allergyFlagHold: string;
      alcoholReview: string;
      orderOf: (name: string) => string;
      myOrder: string;
      notSent: string;
      unsentTotal: string;
      backToGuests: string;
      sharedSplit: (count: number, each: string) => string;
      approvalRejected: string;
      approvalRejectedReason: (reason: string) => string;
      approvalRejectedAskStaff: string;
      approvalRejectedAlternative: (name: string) => string;
      orderedBy: (name: string) => string;
      shareCount: (count: number) => string;
      allocationUnlocked: string;
      allocationLocked: string;
      allocationChanged: string;
      paidShares: (paid: number, total: number) => string;
      editAllocation: string;
      allocationTitle: string;
      allocationAll: string;
      allocationSome: string;
      saveAllocation: string;
      closeAllocation: string;
      noSharedImage: string;
    };
  };
}

const en: Messages = {
  language: "Language",
  theme: "Theme",
  themeLight: "Light",
  themeDark: "Dark",
  themeSection: "Theme",
  themeIntro: "Choose the palette guests and staff see for this restaurant. Every branch uses this theme.",
  themeCurrent: "Saved",
  themePreviewLabel: "Preview",
  themeSave: "Save theme",
  themeCancel: "Cancel",
  themeSaved: "Theme saved for this restaurant.",
  themeSaveFailed: "The theme could not be saved.",
  themeUnsavedTitle: "Discard theme changes?",
  themeUnsavedMessage: "The preview will return to the saved theme.",
  themeStay: "Keep editing",
  themeDiscard: "Discard",
  themePreviewDish: "Seasonal risotto",
  themePreviewNote: "Note for the kitchen",
  themePreviewGuest: "What is vegetarian?",
  themePreviewAssistant: "The risotto is vegetarian. It is finished with herbs and olive oil.",
  themePreviewAdd: "Add to order",
  themeStatusOpen: "Open",
  themeStatusPaid: "Paid",
  themeNames: {
    "gaia-bronze": "GAIA Bronze",
    "navy-champagne": "Navy & Champagne",
    "mocha-luxury": "Mocha Luxury",
    "forest-gold": "Forest & Gold",
    "burgundy-elegance": "Burgundy Elegance",
    "black-silver": "Black & Silver",
    "sage-sand": "Sage & Sand",
    "midnight-plum": "Midnight Plum",
    "terracotta-caramel": "Terracotta & Caramel",
    "petrol-copper": "Petrol & Copper",
    "midnight-pearl": "Midnight & Pearl",
    "olive-limestone": "Olive & Limestone",
    "aubergine-rose": "Aubergine & Rose",
    "cobalt-porcelain": "Cobalt & Porcelain",
    "noir-bronze": "Noir & Bronze",
    "blue-mist": "Blue Mist",
    "champagne-blush": "Champagne Blush",
  },
  brand: "GAIA",
  common: {
    table: "Table",
    tableWithLabel: (label) => `TABLE ${label}`,
    working: "Working…",
  },
  device: {
    connectFailed: "Couldn’t connect this table device.",
    notSeeded: "Device not seeded in Firestore. Run npm run seed:firestore",
  },
  manager: {
    connecting: "Connecting…",
    welcome: "Welcome back",
    welcomeSub: "Open your floor queue to see table orders as they come in.",
    signInSub: "Platform admin, restaurant owner and shift-manager access",
    email: "Work email",
    password: "Password",
    startShift: "Start my shift",
    signingIn: "Signing in…",
    inactiveManager: "This account isn’t an active shift manager.",
    inactiveProfile: "This login does not have an active platform profile.",
    missingAssignment: "This access is missing its restaurant or branch assignment.",
    unsupportedRole: "This platform profile has an unsupported role.",
    enterEmailFirst: "Enter your email first.",
    resetFailed: "Unable to send reset email.",
    profileFailed: "Couldn’t load manager profile.",
    signInFailed: "Couldn’t sign in. Check your email and password.",
    greeting: (name) => `Hi ${name} — stay on top of the floor`,
    live: "Live",
    reconnecting: "Reconnecting…",
    offline: "Offline",
    queueViewsAria: "Queue views",
    actionFailed: "That didn’t work — try again.",
  },
  guest: {
    loadingApp: "Opening the restaurant…",
    loadingAuth: "Connecting you…",
    loadingJoin: "Joining your table…",
    loadingMenu: "Loading the menu…",
    invalidToken: "This table link is not valid.",
    revokedToken: "This table link is no longer active.",
    disabledToken: "This table link is turned off.",
    orderingDisabled: "This restaurant is not seating guests from the table link right now.",
    tableUnavailable: "This table is not available right now.",
    tableNotOpen: "Please ask staff to open the table.",
    network: "We could not reach the restaurant. Check your connection and try again.",
    authFailed: "We could not connect this browser. Try again.",
    menuFailed: "We could not load the menu.",
    emptyMenu: "This branch has no dishes on the menu right now.",
    assistantUnavailable: "The menu assistant is unavailable right now.",
    retry: "Try again",
    connected: "You are connected to this table",
    menuTitle: "Menu",
    askPlaceholder: "Ask about a dish, a price, or ingredients",
    chatPlaceholder: "Write a message",
    chatPlaceholderVoice: "Write or hold to talk",
    send: "Send",
    thinking: "Checking the menu…",
    assistantError: "We could not get an answer. Try again.",
    unavailableItem: "Unavailable",
    menuUnknown: "That is not in the menu information we have, so there is no guessed answer.",
    orderingLater: "Use Add to order on the menu. I can still answer questions about dishes.",
    closeChat: "Close",
    openChat: "Ask about the menu",
    sessionClosed: "This table session has ended, so that message was not saved.",
    textMode: "Text",
    voiceMode: "Voice mode live",
    addToOrder: "Add to order",
    adding: "Adding…",
    yourOrder: "Your order",
    orderEmpty: "No items yet",
    unsentCart: "Not sent yet",
    submitOrder: "Confirm and send",
    submittingOrder: "Sending",
    tableBill: "Table bill",
    billFigureTotal: (amount) => `Total ${amount}`,
    billFigurePaid: (amount) => `Paid ${amount}`,
    billFigureLeft: (amount) => `Left ${amount}`,
    selectDiner: name => `Select all payable items for ${name}`,
    payMyShare: "Pay my share",
    payForOthers: "Pay for others",
    payRemainingBalance: (amount) => `Pay remaining balance (${amount})`,
    payChosen: (amount) => `Pay ${amount}`,
    payHeading: (amount, scope) => `Pay ${amount} (${scope})`,
    payScopeMine: "my share",
    payScopeSelection: "selected items",
    payScopeRemainder: "remaining balance",
    callRunnerCash: (amount) => `Call runner for Cash (${amount})`,
    preparation: "Preparation",
    payThis: "Pay this separately",
    selectToSplit: "Choose the items for a separate bill",
    splitBillTitle: "Bill for the selected items",
    saveSplitBill: "Save this separate bill",
    savedSplitBill: "Reserved items",
    demoPay: "Demo Card — simulated payment",
    demoPayTitle: "Demo Card — simulated payment",
    demoPayNote: "No real card details needed. No money will be transferred.",
    demoPayRemaining: "Pay the remaining bill",
    demoPaid: "Simulated payment successful. No real charge.",
    visitEnded: "Your visit has ended.",
    receiptTitle: "Thank you",
    receiptMethod: (last4) => `Demo card ···· ${last4}`,
    receiptOthers: "The table still has an outstanding balance.",
    receiptOpenBill: "Back to the bill",
    receiptTablePaid: "This table is paid. Staff will clear it.",
    cancelHold: "Cancel this hold",
    cash: "Cash",
    billOpen: "Open",
    billReserved: "Reserved",
    billWaiting: "Waiting for runner",
    billPaid: "Paid",
    cashWaiting: "Cash requested. A runner will collect it.",
    cancelCash: "Cancel cash request",
    orderFailed: "The item could not be added.",
    billUnavailable: "The bill could not be refreshed. Payment stays off until it loads.",
    voiceFailed: "Voice could not start. Allow the microphone and try again.",
    voiceInsecure: "This browser blocks the microphone on an http address. On this computer open http://127.0.0.1:5174. A phone needs HTTPS before live voice can connect.",
    voicePhone: (url) => `This phone cannot open 127.0.0.1. Open ${url} and accept the certificate warning. Live voice can connect after that.`,
    chooseOptions: "Choose an option, then tap the dish again to add it.",
    quantity: "Quantity",
    options: "Options",
    browseMenu: "Browse the menu",
    spotlightTitle: "On the menu",
    backToMenu: "All categories",
    navChat: "Chat",
    navMenu: "Menu",
    navTable: "Table",
    navBill: "Bill",
    searchDishes: "Search dishes",
    clearSearch: "Clear",
    serviceRequests: "Service requests",
    serviceHelp: "How can we help?",
    serviceCutlery: "Cutlery",
    serviceNapkins: "Napkins",
    serviceWater: "Water",
    serviceStaff: "Staff",
    serviceTakeaway: "Takeaway box",
    serviceHighChair: "High chair",
    serviceBill: "Bill",
    serviceMissing: "Missing item",
    serviceReturn: "Return the dish",
    serviceOther: "Other",
    serviceSomethingElse: "Something else",
    serviceMineEmpty: "You have no requests yet.",
    serviceOtherNote: "Write a note for the team",
    serviceSendNote: "Send",
    serviceNoteLabel: "Note for the team",
    serviceSubmit: "Send request",
    serviceNew: "New request",
    serviceMineCount: (count) => `My requests (${count})`,
    serviceBillRequest: "Request the bill",
    serviceReport: "Report to the team",
    serviceMine: "My requests",
    serviceSent: "Sent",
    serviceDone: "Done",
    serviceCancel: "Cancel",
    serviceJustNow: "Just now",
    serviceMinutesAgo: (count) => `${count} min ago`,
    serviceFailed: "Could not send your request",
    serviceBack: "Back",
    vegVegan: "Veg / Vegan",
    hideAllergens: "Hide my allergens",
    allergenPickerTitle: "Allergens to hide",
    allergenPickerNote: "This choice stays on this visit only and is not saved. Remaining unverified dishes are not proven safe.",
    allergenFilterHint: "Separate allergens with commas. Only listed matches are hidden. Check with staff before ordering.",
    allergensUnverified: "Allergens not verified — check with staff",
    allergensPartial: "Allergen list may be incomplete — check with staff",
    dishAllergens: (names) => `Dish allergens: ${names}`,
    hideAllergensUnsafe: "Remaining unverified or empty allergen dishes are not proven safe.",
    billNotCharged: "Not charged",
    shareAskPrompt: "Who shares this dish? All guests, or selected guests?",
    allocationShare: (name, amount) => `${name} · ${amount}`,
    add: "Add",
    reviewOrder: "Review",
    cartEmptyBar: "Your order is empty",
    cartSummary: (count, total) => (count === 1 ? `1 item · ${total}` : `${count} items · ${total}`),
    onlyLeft: (count) => `Only ${count} left`,
    noDishesMatch: "No dishes match.",
    decreaseQuantity: "Decrease quantity",
    increaseQuantity: "Increase quantity",
    allergyFlag: "Allergy flag",
    allergyFlagNotice: "Allergy items go to the manager for approval",
    dishDetails: "Dish details",
    requiredChoice: (count) => `Required · choose ${count}`,
    requiredChoiceRange: (min, max) => `Required · choose ${min}–${max}`,
    optionalChoice: "Optional",
    askGaia: "Ask GAIA",
    askGaiaPrompt: (name) => `Tell me about ${name}`,
    forTheTable: "For the table",
    kitchenNote: "Note for the kitchen (for example: no salt)",
    kitchenNoteLabel: "Note for the kitchen",
    addToOrderPriced: (price) => `Add to order · ${price}`,
    updateDish: "Update dish",
    updateDishPriced: (price) => `Update dish · ${price}`,
    chooseRequired: "Choose the required options.",
    optionLimit: "You can't choose more options in that group.",
    dishOutOfStock: "This dish is out of stock.",
    editDish: "Edit",
    removeDish: "Remove",
    allergyFlagDetail: "Allergy flag for this dish",
    allergyFlagAuto: "This goes to the shift manager for approval.",
    allergyAllergens: "Which allergens?",
    allergyTextLabel: "Other allergy (unverified)",
    allergyTextHint: "Describe the allergy for staff review. It is not matched automatically.",
    addedDish: (name) => `${name} was added to your order.`,
    addedForTable: (name) => `${name} was added for the table.`,
    removedDish: (name) => `${name} was removed from your order.`,
    updatedDishQuantity: (name, quantity) => `${name} quantity is now ${quantity}.`,
    updatedDish: (name) => `${name} was updated in your order.`,
    drinkTiming: "When should the drinks arrive?",
    whichDrink: "Which drink do you mean?",
    drinkTimingEach: "Choose timing for each drink",
    drinkTimingAll: "Apply one timing to every drink (optional)",
    drinkNow: "Now",
    drinkWithStarters: "With starters",
    drinkWithMains: "With mains",
    filters: "Filters",
    allergenLabels: {
      sesame: "Sesame",
      gluten: "Gluten",
      egg: "Egg",
      milk: "Milk",
      fish: "Fish",
      soy: "Soy",
      "tree-nuts": "Tree nuts",
      nuts: "Nuts",
      peanut: "Peanut",
      peanuts: "Peanuts",
      shellfish: "Shellfish",
      celery: "Celery",
      mustard: "Mustard",
      lupin: "Lupin",
      molluscs: "Molluscs",
      sulphites: "Sulphites",
      wheat: "Wheat",
    },
    dietaryLabels: {
      vegan: "Vegan",
      vegetarian: "Vegetarian",
      "gluten-free": "Gluten-free",
      dairy: "Dairy",
      fish: "Fish",
      pescatarian: "Pescatarian",
    },
    tableView: {
      loading: "Loading the table…",
      unavailable: "The table could not be loaded.",
      retry: "Try again",
      empty: "No one is at this table yet.",
      guestFallback: "Guest",
      courseStarter: "First course",
      courseMain: "Main course",
      courseDessert: "Dessert",
      waitingConfirm: "Nothing has been sent yet",
      sentToStation: (station) => `Sent to ${station}`,
      startersKitchen: "Starters are being prepared",
      startersConfirm: "Each guest confirms their own order",
      startersConfirmNote: "Orders are sent as each guest confirms.",
      mainsKitchen: "Mains are being prepared",
      dessertKitchen: "Dessert is being prepared",
      participants: "Guests",
      sharedTitle: "For the table",
      sharedEmpty: "No dishes have been added for the table yet.",
      addShared: "Add a dish for the table",
      addingShared: "Choose a dish for the table",
      cancelShared: "Back to the table",
      sharedAdded: "Added for the table",
      statusChoosing: "Choosing…",
      statusConfirmed: "Confirmed",
      statusSent: "Sent",
      statusReady: "Ready",
      statusServed: "Served",
      dishHeld: "Held",
      dishPending: "Sent",
      dishProgress: "In progress",
      dishReady: "Ready",
      dishServed: "Served",
      dishCancelled: "Cancelled",
      waitingForTiming: "Waiting for timing",
      approvalPending: "Waiting for manager",
      alcoholHold: "Alcohol is awaiting manager approval",
      allergy: (names) => `Dish allergens: ${names}`,
      allergyReview: (names) => `Dish allergens: ${names} (goes to a manager)`,
      allergyFlag: "Allergy flag",
      allergyFlagHold: "Allergy flag — waiting for a manager",
      alcoholReview: "Alcohol requires manager approval",
      orderOf: (name) => `${name}'s order`,
      myOrder: "My order",
      notSent: "Not sent",
      unsentTotal: "Not sent yet",
      backToGuests: "Back to guests",
      sharedSplit: (count, each) => `For the table · split ${count} ways (${each} each)`,
      approvalRejected: "Not approved",
      approvalRejectedReason: (reason) => `Not approved: ${reason}`,
      approvalRejectedAskStaff: "This item was not approved. You can ask staff.",
      approvalRejectedAlternative: (name) => `From the menu: ${name}`,
      orderedBy: (name) => `Ordered for them by ${name}`,
      shareCount: (count) => (count === 1 ? "1 guest" : `${count} guests`),
      allocationUnlocked: "Split can be changed",
      allocationLocked: "Split locked: a share is reserved or paid",
      allocationChanged: "The split changed. Close and reopen it to review the new shares.",
      paidShares: (paid, total) => `${paid}/${total} paid`,
      editAllocation: "Change split",
      allocationTitle: "Who shares this dish",
      allocationAll: "All guests",
      allocationSome: "Selected guests",
      saveAllocation: "Save split",
      closeAllocation: "Close",
      noSharedImage: "Dish",
    },
  },
};

const he: Messages = {
  language: "שפה",
  theme: "ערכת נושא",
  themeLight: "בהיר",
  themeDark: "כהה",
  themeSection: "ערכת נושא",
  themeIntro: "בחרו את הצבעים שהאורחים והצוות רואים במסעדה הזו. כל הסניפים משתמשים בערכת הנושא הזו.",
  themeCurrent: "שמור",
  themePreviewLabel: "תצוגה מקדימה",
  themeSave: "שמירת ערכת נושא",
  themeCancel: "ביטול",
  themeSaved: "ערכת הנושא נשמרה למסעדה הזו.",
  themeSaveFailed: "לא ניתן לשמור את ערכת הנושא.",
  themeUnsavedTitle: "לבטל את שינוי ערכת הנושא?",
  themeUnsavedMessage: "התצוגה תחזור לערכת הנושא השמורה.",
  themeStay: "להמשיך לערוך",
  themeDiscard: "ביטול השינויים",
  themePreviewDish: "ריזוטו עונתי",
  themePreviewNote: "הערה למטבח",
  themePreviewGuest: "מה צמחוני?",
  themePreviewAssistant: "הריזוטו צמחוני. הוא מוגש עם עשבי תיבול ושמן זית.",
  themePreviewAdd: "הוספה להזמנה",
  themeStatusOpen: "פתוח",
  themeStatusPaid: "שולם",
  themeNames: {
    "gaia-bronze": "גאיה ברונזה",
    "navy-champagne": "נייבי ושמפניה",
    "mocha-luxury": "מוקה יוקרתית",
    "forest-gold": "יער וזהב",
    "burgundy-elegance": "בורגונדי אלגנטי",
    "black-silver": "שחור וכסף",
    "sage-sand": "מרווה וחול",
    "midnight-plum": "שזיף חצות",
    "terracotta-caramel": "טרקוטה וקרמל",
    "petrol-copper": "פטרול ונחושת",
    "midnight-pearl": "חצות ופנינה",
    "olive-limestone": "זית ואבן גיר",
    "aubergine-rose": "חציל וורד",
    "cobalt-porcelain": "קובלט ופורצלן",
    "noir-bronze": "נואר וברונזה",
    "blue-mist": "ערפל כחול",
    "champagne-blush": "סומק שמפניה",
  },
  brand: "GAIA",
  common: {
    table: "שולחן",
    tableWithLabel: (label) => `שולחן ${label}`,
    working: "עובדים…",
  },
  device: {
    connectFailed: "לא הצלחנו לחבר את מכשיר השולחן.",
    notSeeded: "המכשיר לא אותחל ב-Firestore. הריצו npm run seed:firestore",
  },
  manager: {
    connecting: "מתחברים…",
    welcome: "ברוכים השבים",
    welcomeSub: "פתחו את תור הרצפה כדי לראות הזמנות מהשולחנות בזמן אמת.",
    signInSub: "גישה למנהל הפלטפורמה, לבעל המסעדה ולמנהל המשמרת",
    email: "אימייל עבודה",
    password: "סיסמה",
    startShift: "התחלת משמרת",
    signingIn: "מתחברים…",
    inactiveManager: "החשבון הזה אינו מנהל משמרת פעיל.",
    inactiveProfile: "לכניסה הזו אין פרופיל פלטפורמה פעיל.",
    missingAssignment: "לגישה הזו חסר שיוך למסעדה או לסניף.",
    unsupportedRole: "לפרופיל הפלטפורמה הזה יש תפקיד שאינו נתמך.",
    enterEmailFirst: "הזינו קודם את האימייל.",
    resetFailed: "לא ניתן לשלוח אימייל לאיפוס.",
    profileFailed: "לא הצלחנו לטעון את פרופיל המנהל.",
    signInFailed: "ההתחברות נכשלה. בדקו אימייל וסיסמה.",
    greeting: (name) => `היי ${name} — שמרו על קצב הרצפה`,
    live: "חי",
    reconnecting: "מתחברים מחדש…",
    offline: "לא מחובר",
    queueViewsAria: "תצוגות תור",
    actionFailed: "זה לא עבד — נסו שוב.",
  },
  guest: {
    loadingApp: "פותחים את המסעדה…",
    loadingAuth: "מחברים אתכם…",
    loadingJoin: "מצטרפים לשולחן…",
    loadingMenu: "טוענים את התפריט…",
    invalidToken: "הקישור לשולחן לא תקין.",
    revokedToken: "הקישור לשולחן כבר לא פעיל.",
    disabledToken: "הקישור לשולחן כבוי כרגע.",
    orderingDisabled: "המסעדה לא מקבלת אורחים מהקישור לשולחן כרגע.",
    tableUnavailable: "השולחן לא זמין כרגע.",
    tableNotOpen: "בקשו מהצוות לפתוח את השולחן.",
    network: "לא הצלחנו להגיע למסעדה. בדקו את החיבור ונסו שוב.",
    authFailed: "לא הצלחנו לחבר את הדפדפן. נסו שוב.",
    menuFailed: "לא הצלחנו לטעון את התפריט.",
    emptyMenu: "אין כרגע מנות בתפריט של הסניף.",
    assistantUnavailable: "העוזר לתפריט לא זמין כרגע.",
    retry: "נסו שוב",
    connected: "אתם מחוברים לשולחן",
    menuTitle: "התפריט",
    askPlaceholder: "שאלה על מנה, מחיר או רכיבים",
    chatPlaceholder: "כתבו הודעה",
    chatPlaceholderVoice: "כתבו או החזיקו לדיבור",
    send: "שליחה",
    thinking: "בודקים בתפריט…",
    assistantError: "לא הצלחנו לקבל תשובה. נסו שוב.",
    unavailableItem: "אזל מהמלאי",
    menuUnknown: "המידע הזה לא נמצא בתפריט, אז אין תשובה משוערת.",
    orderingLater: "כדי להוסיף מנה, השתמשו בכפתור הוספה להזמנה. אפשר עדיין לשאול על המנות.",
    closeChat: "סגירה",
    openChat: "שאלו על התפריט",
    sessionClosed: "הביקור בשולחן הסתיים, אז ההודעה לא נשמרה.",
    textMode: "טקסט",
    voiceMode: "שיחה קולית חיה",
    addToOrder: "הוספה להזמנה",
    adding: "מוסיפים…",
    yourOrder: "ההזמנה",
    orderEmpty: "עדיין אין מנות",
    unsentCart: "עדיין לא נשלח",
    submitOrder: "אישור ושליחה",
    submittingOrder: "שולחת",
    tableBill: "חשבון השולחן",
    billFigureTotal: (amount) => `סה״כ ${amount}`,
    billFigurePaid: (amount) => `שולם ${amount}`,
    billFigureLeft: (amount) => `נותר ${amount}`,
    selectDiner: name => `בחירת כל הפריטים לתשלום עבור ${name}`,
    payMyShare: "תשלום על החלק שלי",
    payForOthers: "תשלום עבור אחרים",
    payRemainingBalance: (amount) => `תשלום על היתרה (${amount})`,
    payChosen: (amount) => `תשלום ${amount}`,
    payHeading: (amount, scope) => `תשלום ${amount} (${scope})`,
    payScopeMine: "החלק שלי",
    payScopeSelection: "פריטים שנבחרו",
    payScopeRemainder: "היתרה",
    callRunnerCash: (amount) => `קריאה לרץ למזומן (${amount})`,
    preparation: "הכנה",
    payThis: "לשלם על זה בנפרד",
    selectToSplit: "סמנו את הפריטים לחשבון נפרד",
    splitBillTitle: "חשבון על הפריטים שנבחרו",
    saveSplitBill: "שמירת החשבון הנפרד",
    savedSplitBill: "פריטים שמורים לתשלום",
    demoPay: "תשלום בכרטיס הדגמה — הדמיה בלבד",
    demoPayTitle: "כרטיס הדגמה — הדמיית תשלום",
    demoPayNote: "אין צורך בפרטי כרטיס. לא מתבצע חיוב אמיתי.",
    demoPayRemaining: "תשלום על יתרת החשבון",
    demoPaid: "הדמיית התשלום הצליחה. לא בוצע חיוב אמיתי.",
    visitEnded: "הביקור שלך הסתיים.",
    receiptTitle: "תודה",
    receiptMethod: (last4) => `כרטיס הדגמה ···· ${last4}`,
    receiptOthers: "נותרה יתרה לתשלום בשולחן.",
    receiptOpenBill: "חזרה לחשבון",
    receiptTablePaid: "השולחן שולם. הצוות יפנה אותו.",
    cancelHold: "לבטל את השמירה",
    cash: "מזומן",
    billOpen: "פתוח",
    billReserved: "שמור",
    billWaiting: "ממתין לרץ",
    billPaid: "שולם",
    cashWaiting: "בקשת המזומן נשלחה. רץ יאסוף אותה.",
    cancelCash: "לבטל את בקשת המזומן",
    orderFailed: "לא הצלחנו להוסיף את המנה.",
    billUnavailable: "לא הצלחנו לרענן את החשבון. התשלום כבוי עד שייטען.",
    voiceFailed: "השיחה הקולית לא התחברה. אשרו את המיקרופון ונסו שוב.",
    voiceInsecure: "הדפדפן חוסם את המיקרופון בכתובת http. במחשב פתחו http://127.0.0.1:5174. בטלפון השיחה הקולית נפתחת רק בכתובת מאובטחת.",
    voicePhone: (url) => `הטלפון לא יכול לפתוח את 127.0.0.1. פתחו בטלפון את ${url} ואשרו את אזהרת האישור. אחר כך השיחה הקולית יכולה להתחבר.`,
    chooseOptions: "בחרו אפשרות, ואז לחצו שוב על המנה כדי להוסיף אותה.",
    quantity: "כמות",
    options: "אפשרויות",
    browseMenu: "עיון בתפריט",
    spotlightTitle: "מהתפריט",
    backToMenu: "כל הקטגוריות",
    navChat: "צ'אט",
    navMenu: "תפריט",
    navTable: "שולחן",
    navBill: "חשבון",
    searchDishes: "חיפוש מנות",
    clearSearch: "ניקוי",
    serviceRequests: "בקשות שירות",
    serviceHelp: "במה אפשר לעזור?",
    serviceCutlery: "סכו״ם",
    serviceNapkins: "מפיות",
    serviceWater: "מים",
    serviceStaff: "איש צוות",
    serviceTakeaway: "קופסה לדרך",
    serviceHighChair: "כיסא תינוק",
    serviceBill: "חשבון",
    serviceMissing: "פריט חסר",
    serviceReturn: "להחזיר מנה",
    serviceOther: "בקשה אחרת",
    serviceSomethingElse: "משהו אחר",
    serviceMineEmpty: "אין בקשות עדיין.",
    serviceOtherNote: "כתבו הערה לצוות",
    serviceSendNote: "שליחה",
    serviceNoteLabel: "הערה לצוות",
    serviceSubmit: "שליחת בקשה",
    serviceNew: "בקשה חדשה",
    serviceMineCount: (count) => `הבקשות שלי (${count})`,
    serviceBillRequest: "בקשת חשבון",
    serviceReport: "דיווח לצוות",
    serviceMine: "הבקשות שלי",
    serviceSent: "נשלח",
    serviceDone: "בוצע",
    serviceCancel: "ביטול",
    serviceJustNow: "עכשיו",
    serviceMinutesAgo: (count) => `לפני ${count} דק׳`,
    serviceFailed: "שליחת הבקשה נכשלה",
    serviceBack: "חזרה",
    vegVegan: "צמחוני / טבעוני",
    hideAllergens: "הסתרת האלרגנים שלי",
    allergenPickerTitle: "אלרגנים להסתרה",
    allergenPickerNote: "הבחירה נשארת בביקור הזה בלבד ולא נשמרת. מנות לא מאומתות אינן מוכחות כבטוחות.",
    allergenFilterHint: "יש להפריד בין אלרגנים בפסיקים. רק התאמות לרשימה מוסתרות. יש לבדוק עם הצוות לפני ההזמנה.",
    allergensUnverified: "נתוני אלרגנים לא אומתו — בדקו עם הצוות",
    dishAllergens: (names) => `אלרגנים במנה: ${names}`,
    hideAllergensUnsafe: "מנות שנותרו לא מאומתות או בלי רשימת אלרגנים אינן מוכחות כבטוחות.",
    billNotCharged: "לא חויב",
    shareAskPrompt: "מי משתתף במנה הזו? כל האורחים, או אורחים נבחרים?",
    allocationShare: (name, amount) => `${name} · ${amount}`,
    allergensPartial: "רשימת האלרגנים עשויה להיות חלקית — בדקו עם הצוות",
    add: "הוספה",
    reviewOrder: "לסיכום",
    cartEmptyBar: "ההזמנה ריקה",
    cartSummary: (count, total) => (count === 1 ? `פריט אחד · ${total}` : `${count} פריטים · ${total}`),
    onlyLeft: (count) => `נותרו ${count}`,
    noDishesMatch: "אין מנות תואמות.",
    decreaseQuantity: "הפחתת כמות",
    increaseQuantity: "הגדלת כמות",
    allergyFlag: "סימון אלרגיה",
    allergyFlagNotice: "פריטים עם סימון אלרגיה עוברים לאישור המנהל",
    dishDetails: "פרטי המנה",
    requiredChoice: (count) => `חובה · בחירה ${count}`,
    requiredChoiceRange: (min, max) => `חובה · בחירה ${min}–${max}`,
    optionalChoice: "רשות",
    askGaia: "שאלו את גאיה",
    askGaiaPrompt: (name) => `ספרו לי על ${name}`,
    forTheTable: "לשולחן",
    kitchenNote: "הערה למטבח (למשל: בלי מלח)",
    kitchenNoteLabel: "הערה למטבח",
    addToOrderPriced: (price) => `הוספה להזמנה · ${price}`,
    updateDish: "עדכון המנה",
    updateDishPriced: (price) => `עדכון המנה · ${price}`,
    chooseRequired: "בחרו את האפשרויות החובה.",
    optionLimit: "אי אפשר לבחור עוד אפשרויות בקבוצה הזו.",
    dishOutOfStock: "המנה אזלה.",
    editDish: "עריכה",
    removeDish: "הסרה",
    allergyFlagDetail: "סימון אלרגיה למנה זו",
    allergyFlagAuto: "יעבור אוטומטית לאישור מנהל המשמרת.",
    allergyAllergens: "אילו אלרגנים?",
    allergyTextLabel: "אלרגיה נוספת (לא מאומתת)",
    allergyTextHint: "יש לתאר את האלרגיה לצוות. הטקסט אינו נבדק אוטומטית מול המנה.",
    addedDish: (name) => `${name} נוסף להזמנה.`,
    addedForTable: (name) => `${name} נוסף לשולחן.`,
    removedDish: (name) => `${name} הוסר מההזמנה.`,
    updatedDishQuantity: (name, quantity) => `הכמות של ${name} עודכנה ל-${quantity}.`,
    updatedDish: (name) => `${name} עודכן בהזמנה.`,
    drinkTiming: "מתי להביא את השתייה?",
    whichDrink: "לאיזה משקה התכוונתם?",
    drinkTimingEach: "בחרו תזמון לכל משקה",
    drinkTimingAll: "החלת תזמון אחד על כל המשקאות (רשות)",
    drinkNow: "עכשיו",
    drinkWithStarters: "עם המנות הראשונות",
    drinkWithMains: "עם המנות העיקריות",
    filters: "סינון",
    allergenLabels: {
      sesame: "שומשום",
      gluten: "גלוטן",
      egg: "ביצה",
      milk: "חלב",
      fish: "דג",
      soy: "סויה",
      "tree-nuts": "אגוזי עץ",
      nuts: "אגוזים",
      peanut: "בוטן",
      peanuts: "בוטנים",
      shellfish: "פירות ים",
      celery: "סלרי",
      mustard: "חרדל",
      lupin: "תורמוס",
      molluscs: "רכיכות",
      sulphites: "סולפיטים",
      wheat: "חיטה",
    },
    dietaryLabels: {
      vegan: "טבעוני",
      vegetarian: "צמחוני",
      "gluten-free": "ללא גלוטן",
      dairy: "חלבי",
      fish: "דג",
      pescatarian: "פסקטריאני",
    },
    tableView: {
      loading: "טוענים את השולחן…",
      unavailable: "לא הצלחנו לטעון את השולחן.",
      retry: "נסו שוב",
      empty: "עדיין אין אורחים בשולחן.",
      guestFallback: "אורח",
      courseStarter: "מנה ראשונה",
      courseMain: "מנה עיקרית",
      courseDessert: "קינוח",
      waitingConfirm: "עדיין לא נשלח כלום",
      sentToStation: (station) => `נשלח ל${station}`,
      startersKitchen: "המנות הראשונות בהכנה",
      startersConfirm: "כל אורח מאשר את ההזמנה שלו",
      startersConfirmNote: "ההזמנה נשלחת עם אישור האורח.",
      mainsKitchen: "המנות העיקריות בהכנה",
      dessertKitchen: "הקינוח בהכנה",
      participants: "אורחים",
      sharedTitle: "לשולחן",
      sharedEmpty: "עדיין לא נוספו מנות לשולחן.",
      addShared: "הוספת מנה לשולחן",
      addingShared: "בחרו מנה לשולחן",
      cancelShared: "חזרה לשולחן",
      sharedAdded: "נוספה לשולחן",
      statusChoosing: "בבחירה…",
      statusConfirmed: "אושר",
      statusSent: "נשלח",
      statusReady: "מוכן",
      statusServed: "הוגש",
      dishHeld: "ממתין",
      dishPending: "נשלח",
      dishProgress: "בהכנה",
      dishReady: "מוכן",
      dishServed: "הוגש",
      dishCancelled: "בוטל",
      waitingForTiming: "ממתין לתזמון",
      approvalPending: "ממתין לאישור מנהל",
      alcoholHold: "אלכוהול ממתין לאישור מנהל המשמרת",
      allergy: (names) => `אלרגנים במנה: ${names}`,
      allergyReview: (names) => `אלרגנים במנה: ${names} (יעבור לאישור מנהל)`,
      allergyFlag: "סימון אלרגיה",
      allergyFlagHold: "סימון אלרגיה — ממתין לאישור מנהל",
      alcoholReview: "אלכוהול דורש אישור של מנהל המשמרת",
      orderOf: (name) => `ההזמנה של ${name}`,
      myOrder: "ההזמנה שלי",
      notSent: "לא נשלח",
      unsentTotal: "ס״כ טרם נשלח",
      backToGuests: "חזרה לאורחים",
      sharedSplit: (count, each) => `לשולחן · מתחלק ל-${count} (${each} לאורח)`,
      approvalRejected: "לא אושר",
      approvalRejectedReason: (reason) => `לא אושר: ${reason}`,
      approvalRejectedAskStaff: "הפריט לא אושר. אפשר לשאול את הצוות.",
      approvalRejectedAlternative: (name) => `מהתפריט: ${name}`,
      orderedBy: (name) => `הוזמן עבורם על ידי ${name}`,
      shareCount: (count) => (count === 1 ? "אורח אחד" : `${count} אורחים`),
      allocationUnlocked: "אפשר לשנות את החלוקה",
      allocationLocked: "החלוקה נעולה כי חלק מהמנה שמור לתשלום או שולם",
      allocationChanged: "החלוקה השתנתה. סגרו ופתחו אותה מחדש כדי לראות את החלקים המעודכנים.",
      paidShares: (paid, total) => `${paid}/${total} שולמו`,
      editAllocation: "שינוי חלוקה",
      allocationTitle: "מי חולק את המנה",
      allocationAll: "כל האורחים",
      allocationSome: "אורחים נבחרים",
      saveAllocation: "שמירת חלוקה",
      closeAllocation: "סגירה",
      noSharedImage: "מנה",
    },
  },
};

const ru: Messages = {
  language: "Язык",
  theme: "Тема",
  themeLight: "Светлая",
  themeDark: "Тёмная",
  themeSection: "Тема",
  themeIntro: "Выберите палитру, которую гости и сотрудники видят в этом ресторане. Все филиалы используют эту тему.",
  themeCurrent: "Сохранено",
  themePreviewLabel: "Предпросмотр",
  themeSave: "Сохранить тему",
  themeCancel: "Отмена",
  themeSaved: "Тема сохранена для этого ресторана.",
  themeSaveFailed: "Не удалось сохранить тему.",
  themeUnsavedTitle: "Отменить изменения темы?",
  themeUnsavedMessage: "Предпросмотр вернётся к сохранённой теме.",
  themeStay: "Продолжить",
  themeDiscard: "Отменить",
  themePreviewDish: "Сезонное ризотто",
  themePreviewNote: "Заметка для кухни",
  themePreviewGuest: "Что здесь вегетарианское?",
  themePreviewAssistant: "Ризотто вегетарианское. Оно подаётся с травами и оливковым маслом.",
  themePreviewAdd: "Добавить в заказ",
  themeStatusOpen: "Открыто",
  themeStatusPaid: "Оплачено",
  themeNames: {
    "gaia-bronze": "GAIA бронза",
    "navy-champagne": "Тёмно-синий и шампань",
    "mocha-luxury": "Мокко люкс",
    "forest-gold": "Лес и золото",
    "burgundy-elegance": "Бургундская элегантность",
    "black-silver": "Чёрный и серебро",
    "sage-sand": "Шалфей и песок",
    "midnight-plum": "Полночная слива",
    "terracotta-caramel": "Терракота и карамель",
    "petrol-copper": "Петрол и медь",
    "midnight-pearl": "Полночь и жемчуг",
    "olive-limestone": "Олива и известняк",
    "aubergine-rose": "Баклажан и роза",
    "cobalt-porcelain": "Кобальт и фарфор",
    "noir-bronze": "Нуар и бронза",
    "blue-mist": "Голубая дымка",
    "champagne-blush": "Шампань и румянец",
  },
  brand: "GAIA",
  common: {
    table: "Стол",
    tableWithLabel: (label) => `СТОЛ ${label}`,
    working: "Обработка…",
  },
  device: {
    connectFailed: "Не удалось подключить устройство стола.",
    notSeeded: "Устройство не создано в Firestore. Запустите npm run seed:firestore",
  },
  manager: {
    connecting: "Подключение…",
    welcome: "С возвращением",
    welcomeSub: "Откройте очередь зала, чтобы видеть заказы столов в реальном времени.",
    signInSub: "Доступ администратора платформы, владельца ресторана и менеджера смены",
    email: "Рабочий email",
    password: "Пароль",
    startShift: "Начать смену",
    signingIn: "Вход…",
    inactiveManager: "Этот аккаунт не является активным менеджером смены.",
    inactiveProfile: "У этого входа нет активного профиля платформы.",
    missingAssignment: "Для этого доступа не указан ресторан или филиал.",
    unsupportedRole: "У этого профиля платформы неподдерживаемая роль.",
    enterEmailFirst: "Сначала введите email.",
    resetFailed: "Не удалось отправить письмо для сброса.",
    profileFailed: "Не удалось загрузить профиль менеджера.",
    signInFailed: "Не удалось войти. Проверьте email и пароль.",
    greeting: (name) => `Привет, ${name} — следите за залом`,
    live: "Онлайн",
    reconnecting: "Переподключение…",
    offline: "Офлайн",
    queueViewsAria: "Виды очереди",
    actionFailed: "Не сработало — попробуйте снова.",
  },
  guest: {
    loadingApp: "Открываем ресторан…",
    loadingAuth: "Подключаем вас…",
    loadingJoin: "Присоединяем к столу…",
    loadingMenu: "Загружаем меню…",
    invalidToken: "Ссылка на стол недействительна.",
    revokedToken: "Ссылка на стол больше не активна.",
    disabledToken: "Ссылка на стол сейчас отключена.",
    orderingDisabled: "Ресторан сейчас не принимает гостей по ссылке на стол.",
    tableUnavailable: "Этот стол сейчас недоступен.",
    tableNotOpen: "Попросите персонал открыть стол.",
    network: "Не удалось связаться с рестораном. Проверьте соединение и попробуйте снова.",
    authFailed: "Не удалось подключить этот браузер. Попробуйте снова.",
    menuFailed: "Не удалось загрузить меню.",
    emptyMenu: "В меню этого филиала сейчас нет блюд.",
    assistantUnavailable: "Помощник по меню сейчас недоступен.",
    retry: "Попробовать снова",
    connected: "Вы подключены к этому столу",
    menuTitle: "Меню",
    askPlaceholder: "Спросите о блюде, цене или составе",
    chatPlaceholder: "Напишите сообщение",
    chatPlaceholderVoice: "Напишите или удерживайте",
    send: "Отправить",
    thinking: "Проверяем меню…",
    assistantError: "Не удалось получить ответ. Попробуйте снова.",
    unavailableItem: "Нет в наличии",
    menuUnknown: "Этой информации нет в меню, поэтому мы не угадываем ответ.",
    orderingLater: "Чтобы добавить блюдо, используйте кнопку добавления в заказ. Вопросы о меню по-прежнему можно задавать.",
    closeChat: "Закрыть",
    openChat: "Спросить о меню",
    sessionClosed: "Сессия стола завершена, поэтому это сообщение не сохранено.",
    textMode: "Текст",
    voiceMode: "Живой голос",
    addToOrder: "Добавить в заказ",
    adding: "Добавляем…",
    yourOrder: "Ваш заказ",
    orderEmpty: "Пока нет блюд",
    unsentCart: "Ещё не отправлено",
    submitOrder: "Подтвердить и отправить",
    submittingOrder: "Отправка",
    tableBill: "Счёт стола",
    billFigureTotal: (amount) => `Итого ${amount}`,
    billFigurePaid: (amount) => `Оплачено ${amount}`,
    billFigureLeft: (amount) => `Осталось ${amount}`,
    selectDiner: name => `Выбрать все позиции для оплаты за ${name}`,
    payMyShare: "Оплатить мою долю",
    payForOthers: "Оплатить за других",
    payRemainingBalance: (amount) => `Оплатить остаток (${amount})`,
    payChosen: (amount) => `Оплатить ${amount}`,
    payHeading: (amount, scope) => `Оплатить ${amount} (${scope})`,
    payScopeMine: "моя доля",
    payScopeSelection: "выбранные блюда",
    payScopeRemainder: "остаток",
    callRunnerCash: (amount) => `Вызвать раннера за наличными (${amount})`,
    preparation: "Готовка",
    payThis: "Оплатить отдельно",
    selectToSplit: "Отметьте блюда для отдельного счёта",
    splitBillTitle: "Счёт только за выбранные блюда",
    saveSplitBill: "Сохранить отдельный счёт",
    savedSplitBill: "Зарезервировано для оплаты",
    demoPay: "Демо-карта — имитация оплаты",
    demoPayTitle: "Демо-карта — имитация оплаты",
    demoPayNote: "Данные карты не нужны. Деньги не списываются.",
    demoPayRemaining: "Оплатить остаток счёта",
    demoPaid: "Имитация оплаты успешна. Деньги не списаны.",
    visitEnded: "Ваш визит завершён.",
    receiptTitle: "Спасибо",
    receiptMethod: (last4) => `Демо-карта ···· ${last4}`,
    receiptOthers: "Счёт стола ещё не оплачен полностью.",
    receiptOpenBill: "К счёту",
    receiptTablePaid: "Стол оплачен. Персонал его освободит.",
    cancelHold: "Отменить резерв",
    cash: "Наличные",
    billOpen: "Открыто",
    billReserved: "Зарезервировано",
    billWaiting: "Ожидает раннера",
    billPaid: "Оплачено",
    cashWaiting: "Запрос наличных отправлен. Раннер заберёт их.",
    cancelCash: "Отменить запрос наличных",
    orderFailed: "Не удалось добавить блюдо.",
    billUnavailable: "Не удалось обновить счёт. Оплата отключена, пока счёт не загрузится.",
    voiceFailed: "Голосовой разговор не подключился. Разрешите микрофон и попробуйте снова.",
    voiceInsecure: "Браузер блокирует микрофон на адресе http. На компьютере откройте http://127.0.0.1:5174. На телефоне для живого голоса нужен HTTPS.",
    voicePhone: (url) => `Телефон не открывает 127.0.0.1. Откройте на телефоне ${url} и подтвердите предупреждение о сертификате. После этого живой голос сможет подключиться.`,
    chooseOptions: "Выберите вариант, затем нажмите блюдо ещё раз, чтобы добавить его.",
    quantity: "Количество",
    options: "Опции",
    browseMenu: "Смотреть меню",
    spotlightTitle: "Из меню",
    backToMenu: "Все категории",
    navChat: "Чат",
    navMenu: "Меню",
    navTable: "Стол",
    navBill: "Счёт",
    searchDishes: "Поиск блюд",
    clearSearch: "Очистить",
    serviceRequests: "Запросы обслуживания",
    serviceHelp: "Чем помочь?",
    serviceCutlery: "Приборы",
    serviceNapkins: "Салфетки",
    serviceWater: "Вода",
    serviceStaff: "Сотрудник",
    serviceTakeaway: "Коробка с собой",
    serviceHighChair: "Детский стул",
    serviceBill: "Счёт",
    serviceMissing: "Не хватает блюда",
    serviceReturn: "Вернуть блюдо",
    serviceOther: "Другое",
    serviceSomethingElse: "Что-то другое",
    serviceMineEmpty: "Запросов пока нет.",
    serviceOtherNote: "Напишите заметку команде",
    serviceSendNote: "Отправить",
    serviceNoteLabel: "Заметка команде",
    serviceSubmit: "Отправить запрос",
    serviceNew: "Новый запрос",
    serviceMineCount: (count) => `Мои запросы (${count})`,
    serviceBillRequest: "Попросить счёт",
    serviceReport: "Сообщить команде",
    serviceMine: "Мои запросы",
    serviceSent: "Отправлено",
    serviceDone: "Готово",
    serviceCancel: "Отмена",
    serviceJustNow: "Только что",
    serviceMinutesAgo: (count) => `${count} мин назад`,
    serviceFailed: "Не удалось отправить запрос",
    serviceBack: "Назад",
    vegVegan: "Вегетарианское / веган",
    hideAllergens: "Скрыть мои аллергены",
    allergenPickerTitle: "Аллергены, которые скрыть",
    allergenPickerNote: "Выбор остаётся только на этот визит и не сохраняется. Непроверенные блюда не доказаны как безопасные.",
    allergenFilterHint: "Разделяйте аллергены запятыми. Скрываются только совпадения со списком. Уточните у персонала перед заказом.",
    allergensUnverified: "Аллергены не проверены — уточните у персонала",
    dishAllergens: (names) => `Аллергены блюда: ${names}`,
    hideAllergensUnsafe: "Оставшиеся блюда без подтверждённого списка аллергенов не доказаны как безопасные.",
    billNotCharged: "Не списано",
    shareAskPrompt: "Кто делит это блюдо? Все гости или выбранные гости?",
    allocationShare: (name, amount) => `${name} · ${amount}`,
    allergensPartial: "Список аллергенов может быть неполным — уточните у персонала",
    add: "Добавить",
    reviewOrder: "Просмотр",
    cartEmptyBar: "Заказ пуст",
    cartSummary: (count, total) => {
      const mod10 = count % 10;
      const mod100 = count % 100;
      const noun = mod10 === 1 && mod100 !== 11
        ? "блюдо"
        : mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)
          ? "блюда"
          : "блюд";
      return `${count} ${noun} · ${total}`;
    },
    onlyLeft: (count) => `Осталось ${count}`,
    noDishesMatch: "Нет подходящих блюд.",
    decreaseQuantity: "Уменьшить количество",
    increaseQuantity: "Увеличить количество",
    allergyFlag: "Отметка об аллергии",
    allergyFlagNotice: "Блюда с отметкой об аллергии уходят на подтверждение менеджера",
    dishDetails: "Состав блюда",
    requiredChoice: (count) => `Обязательно · выбрать ${count}`,
    requiredChoiceRange: (min, max) => `Обязательно · выбрать ${min}–${max}`,
    optionalChoice: "Необязательно",
    askGaia: "Спросить Гайю",
    askGaiaPrompt: (name) => `Расскажите о ${name}`,
    forTheTable: "На стол",
    kitchenNote: "Заметка для кухни (например: без соли)",
    kitchenNoteLabel: "Заметка для кухни",
    addToOrderPriced: (price) => `Добавить в заказ · ${price}`,
    updateDish: "Обновить блюдо",
    updateDishPriced: (price) => `Обновить блюдо · ${price}`,
    chooseRequired: "Выберите обязательные варианты.",
    optionLimit: "В этой группе больше выбрать нельзя.",
    dishOutOfStock: "Этого блюда нет в наличии.",
    editDish: "Изменить",
    removeDish: "Удалить",
    allergyFlagDetail: "Отметка об аллергии для этого блюда",
    allergyFlagAuto: "Блюдо уйдёт на подтверждение менеджера смены.",
    allergyAllergens: "Какие аллергены?",
    allergyTextLabel: "Другая аллергия (не проверено)",
    allergyTextHint: "Опишите аллергию для персонала. Автоматическая проверка не выполняется.",
    addedDish: (name) => `${name} добавлено в заказ.`,
    addedForTable: (name) => `${name} добавлено на стол.`,
    removedDish: (name) => `${name} убрано из заказа.`,
    updatedDishQuantity: (name, quantity) => `Количество «${name}» теперь ${quantity}.`,
    updatedDish: (name) => `${name} обновлено в заказе.`,
    drinkTiming: "Когда принести напитки?",
    whichDrink: "Какой напиток вы имеете в виду?",
    drinkTimingEach: "Выберите время для каждого напитка",
    drinkTimingAll: "Одно время для всех напитков (необязательно)",
    drinkNow: "Сейчас",
    drinkWithStarters: "С закусками",
    drinkWithMains: "С основными блюдами",
    filters: "Фильтры",
    allergenLabels: {
      sesame: "Кунжут",
      gluten: "Глютен",
      egg: "Яйцо",
      milk: "Молоко",
      fish: "Рыба",
      soy: "Соя",
      "tree-nuts": "Орехи",
      nuts: "Орехи",
      peanut: "Арахис",
      peanuts: "Арахис",
      shellfish: "Моллюски",
      celery: "Сельдерей",
      mustard: "Горчица",
      lupin: "Люпин",
      molluscs: "Моллюски",
      sulphites: "Сульфиты",
      wheat: "Пшеница",
    },
    dietaryLabels: {
      vegan: "Веган",
      vegetarian: "Вегетарианское",
      "gluten-free": "Без глютена",
      dairy: "Молочное",
      fish: "Рыба",
      pescatarian: "Пескатарианское",
    },
    tableView: {
      loading: "Загружаем стол…",
      unavailable: "Не удалось загрузить стол.",
      retry: "Повторить",
      empty: "За столом пока никого нет.",
      guestFallback: "Гость",
      courseStarter: "Первое блюдо",
      courseMain: "Основное блюдо",
      courseDessert: "Десерт",
      waitingConfirm: "Пока ничего не отправлено",
      sentToStation: (station) => `Отправлено: ${station}`,
      startersKitchen: "Закуски готовятся",
      startersConfirm: "Каждый гость подтверждает свой заказ",
      startersConfirmNote: "Заказы отправляются по мере подтверждения.",
      mainsKitchen: "Основные блюда готовятся",
      dessertKitchen: "Десерт готовится",
      participants: "Гости",
      sharedTitle: "На стол",
      sharedEmpty: "Блюд на стол пока нет.",
      addShared: "Добавить блюдо на стол",
      addingShared: "Выберите блюдо на стол",
      cancelShared: "Назад к столу",
      sharedAdded: "Добавлено на стол",
      statusChoosing: "Выбирает",
      statusConfirmed: "Подтверждено",
      statusSent: "Отправлено",
      statusReady: "Готово",
      statusServed: "Подано",
      dishHeld: "Ожидает",
      dishPending: "Отправлено",
      dishProgress: "Готовится",
      dishReady: "Готово",
      dishServed: "Подано",
      dishCancelled: "Отменено",
      waitingForTiming: "Ожидает подачи",
      approvalPending: "Ждёт подтверждения менеджера",
      alcoholHold: "Алкоголь ожидает подтверждения менеджера",
      allergy: (names) => `Аллергены блюда: ${names}`,
      allergyReview: (names) => `Аллергены блюда: ${names} (нужно подтверждение менеджера)`,
      allergyFlag: "Отметка об аллергии",
      allergyFlagHold: "Отметка об аллергии — ждёт подтверждения менеджера",
      alcoholReview: "Алкоголь требует подтверждения менеджера",
      orderOf: (name) => `Заказ ${name}`,
      myOrder: "Мой заказ",
      notSent: "Не отправлено",
      unsentTotal: "Ещё не отправлено",
      backToGuests: "К гостям",
      sharedSplit: (count, each) => `На стол · на ${count} (${each} каждому)`,
      approvalRejected: "Не подтверждено",
      approvalRejectedReason: (reason) => `Не подтверждено: ${reason}`,
      approvalRejectedAskStaff: "Блюдо не подтверждено. Можно спросить персонал.",
      approvalRejectedAlternative: (name) => `Из меню: ${name}`,
      orderedBy: (name) => `Заказано для них: ${name}`,
      shareCount: (count) => (count === 1 ? "1 гость" : `${count} гостей`),
      allocationUnlocked: "Разделение можно изменить",
      allocationLocked: "Разделение закрыто: доля зарезервирована или оплачена",
      allocationChanged: "Доли изменились. Закройте и снова откройте разделение, чтобы проверить их.",
      paidShares: (paid, total) => `${paid}/${total} оплачено`,
      editAllocation: "Изменить разделение",
      allocationTitle: "Кто делит это блюдо",
      allocationAll: "Все гости",
      allocationSome: "Выбранные гости",
      saveAllocation: "Сохранить",
      closeAllocation: "Закрыть",
      noSharedImage: "Блюдо",
    },
  },
};

const ar: Messages = {
  ...en,
  language: "اللغة",
  theme: "المظهر",
  themeLight: "فاتح",
  themeDark: "داكن",
  themeSection: "المظهر",
  common: {
    ...en.common,
    table: "طاولة",
    tableWithLabel: (label) => `طاولة ${label}`,
    working: "جارٍ العمل…",
  },
  manager: {
    ...en.manager,
    connecting: "جارٍ الاتصال…",
    welcome: "مرحباً بعودتك",
    welcomeSub: "افتح قائمة الصالة لرؤية طلبات الطاولات فور وصولها.",
    signInSub: "دخول مدير المنصة وصاحب المطعم ومدير الوردية",
    email: "البريد المهني",
    password: "كلمة المرور",
    startShift: "بدء الوردية",
    signingIn: "جارٍ الدخول…",
    inactiveManager: "هذا الحساب ليس مديراً نشطاً للوردية.",
    inactiveProfile: "لا يوجد ملف منصة نشط لهذا الدخول.",
    missingAssignment: "هذا الوصول يفتقد تعيين المطعم أو الفرع.",
    unsupportedRole: "ملف المنصة هذا يحمل دوراً غير مدعوم.",
    enterEmailFirst: "أدخلوا البريد أولاً.",
    resetFailed: "تعذر إرسال رسالة إعادة التعيين.",
    profileFailed: "تعذر تحميل الملف.",
    signInFailed: "تعذر تسجيل الدخول. تحقق من البريد وكلمة المرور.",
    greeting: (name) => `مرحباً ${name}`,
    live: "مباشر",
    reconnecting: "إعادة الاتصال…",
    offline: "غير متصل",
    queueViewsAria: "عروض القائمة",
    actionFailed: "لم ينجح ذلك. حاول مرة أخرى.",
  },
  // The complete Arabic guest dictionary is built by guestMessages below.
};

function guestMessages(locale: "ar" | "es" | "fr"): Messages {
  const base = locale === "ar" ? ar : en;
  const l = (arabic: string, spanish: string, french: string) => ({ ar: arabic, es: spanish, fr: french })[locale];
  const demoPay = l("بطاقة تجريبية — محاكاة الدفع", "Tarjeta demo — pago simulado", "Carte démo — paiement simulé");
  const table = l("طاولة", "Mesa", "Table");
  const retry = l("حاول مجددًا", "Reintentar", "Réessayer");
  const serviceBack = l("رجوع", "Volver", "Retour");
  const allergyFlag = l("تنبيه حساسية", "Alerta de alergia", "Alerte allergie");
  const allergyFlagNotice = l("الأصناف المعلّمة بحساسية تحتاج إلى موافقة المدير", "Los platos con alerta de alergia requieren aprobación del gerente.", "Les plats signalés pour allergie nécessitent l’accord du responsable.");
  const addToOrder = l("إضافة إلى الطلب", "Añadir al pedido", "Ajouter à la commande");
  const updateDish = l("تحديث الطبق", "Actualizar plato", "Modifier le plat");
  const pay = l("دفع", "Pagar", "Payer");
  const forTheTable = l("للطاولة", "Para la mesa", "Pour la table");
  const kitchenNote = l("ملاحظة للمطبخ", "Nota para cocina", "Note pour la cuisine");
  const serviceMine = l("طلباتي", "Mis solicitudes", "Mes demandes");
  const unsentCart = l("لم يُرسل بعد", "Sin enviar", "Non envoyé");
  const required = l("مطلوب · اختر", "Obligatorio · elige", "Obligatoire · choisir");
  return {
    ...base,
    language: l("اللغة", "Idioma", "Langue"), theme: l("المظهر", "Tema", "Thème"),
    themeLight: l("فاتح", "Claro", "Clair"), themeDark: l("داكن", "Oscuro", "Sombre"),
    common: { table, tableWithLabel: (id) => `${table} ${id}`, working: l("جارٍ العمل…", "Procesando…", "En cours…") },
    guest: {
      // No English fallback: every guest message must be supplied for all three locales.
      loadingApp: l("جارٍ الفتح…", "Abriendo…", "Ouverture…"), loadingJoin: l("جارٍ الانضمام…", "Uniéndote a la mesa…", "Connexion à la table…"),
      loadingAuth: l("جارٍ الاتصال…", "Conectando…", "Connexion…"),
      invalidToken: l("رابط الطاولة غير صالح.", "Enlace de mesa no válido.", "Lien de table non valide."),
      revokedToken: l("رابط الطاولة لم يعد نشطًا.", "El enlace de mesa ya no está activo.", "Ce lien de table n’est plus actif."),
      disabledToken: l("رابط الطاولة معطّل.", "Enlace desactivado.", "Lien de table désactivé."),
      orderingDisabled: l("الطلب غير متاح حاليًا.", "Pedidos no disponibles.", "Commandes indisponibles."),
      tableUnavailable: l("الطاولة غير متاحة.", "Mesa no disponible.", "Table indisponible."),
      tableNotOpen: l("اطلب من الطاقم فتح الطاولة.", "Pide al personal que abra la mesa.", "Demandez au personnel d’ouvrir la table."),
      authFailed: l("تعذر الاتصال. حاول مجددًا.", "Error de conexión. Vuelve a intentarlo.", "Connexion impossible. Réessayez."),
      loadingMenu: l("تحميل القائمة…", "Cargando menú…", "Chargement du menu…"),
      network: l("تحقق من الاتصال وحاول مجددًا.", "Comprueba la conexión e inténtalo de nuevo.", "Vérifiez la connexion et réessayez."),
      menuFailed: l("تعذر تحميل القائمة.", "No se pudo cargar el menú.", "Impossible de charger le menu."),
      emptyMenu: l("لا توجد أطباق الآن.", "No hay platos disponibles.", "Aucun plat disponible."),
      assistantUnavailable: l("المساعد غير متاح حاليًا.", "Asistente no disponible.", "Assistant indisponible."),
      askPlaceholder: l("اسأل عن طبق أو سعر أو مكونات", "Pregunta por un plato, su precio o sus ingredientes", "Posez une question sur un plat, son prix ou ses ingrédients"),
      chatPlaceholder: l("اكتب رسالة", "Escribe un mensaje", "Écrivez un message"),
      chatPlaceholderVoice: l("اكتبوا أو اضغطوا مطولاً للتحدث", "Escribe o mantén pulsado para hablar", "Écrivez ou maintenez pour parler"),
      send: l("إرسال", "Enviar", "Envoyer"),
      assistantError: l("تعذر الحصول على إجابة. حاول مجددًا.", "No se recibió respuesta. Inténtalo de nuevo.", "Pas de réponse. Réessayez."),
      openChat: l("اسأل عن القائمة", "Preguntar por el menú", "Poser une question sur le menu"),
      textMode: l("نص", "Texto", "Texte"), voiceMode: l("محادثة صوتية مباشرة", "Voz en directo", "Conversation vocale en direct"),
      browseMenu: l("تصفح القائمة", "Ver el menú", "Parcourir le menu"), spotlightTitle: l("في القائمة", "En el menú", "Au menu"),
      backToMenu: l("جميع الفئات", "Todas las categorías", "Toutes les catégories"),
      dishDetails: l("تفاصيل الطبق", "Detalles del plato", "Détails du plat"),
      chooseOptions: l("اختر خيارًا ثم اضغط على الطبق لإضافته.", "Elige una opción y pulsa de nuevo el plato para añadirlo.", "Choisissez une option et touchez à nouveau le plat pour l’ajouter."),
      payThis: l("دفع منفصل", "Pagar por separado", "Payer séparément"),
      demoPayRemaining: l("دفع الرصيد المتبقي", "Pagar el saldo pendiente", "Régler le solde"),
      menuUnknown: l("هذه المعلومة غير متوفرة في القائمة، لذلك لا يمكنني تأكيدها.", "Esta información no figura en el menú, así que no puedo confirmarla.", "Cette information ne figure pas au menu, je ne peux donc pas la confirmer."),
      orderingLater: l("استخدم زر الإضافة في القائمة للطلب.", "Usa Añadir en el menú para pedir.", "Utilisez Ajouter dans le menu pour commander."),
      voiceInsecure: l("يتطلب الميكروفون اتصال HTTPS.", "El micrófono requiere HTTPS.", "Le microphone nécessite HTTPS."),
      voicePhone: (url) => l(`يتطلب الصوت اتصال HTTPS: ${url}`, `El audio requiere HTTPS: ${url}`, `L’audio nécessite HTTPS : ${url}`),
      thinking: l("جارٍ التحقق…", "Consultando el menú…", "Consultation du menu…"),
      sessionClosed: l("انتهت جلسة الطاولة ولم تُحفظ الرسالة.", "La sesión de la mesa ha finalizado. El mensaje no se guardó.", "La session de la table est terminée. Le message n’a pas été enregistré."),
      connected: l("اتصلت بالطاولة", "Conexión con la mesa establecida", "Connexion à la table établie"),
      retry, closeChat: l("إغلاق", "Cerrar", "Fermer"),
      voiceFailed: l("تعذر تشغيل الصوت. اسمحوا باستخدام الميكروفون وحاولوا مجددًا.", "No se pudo iniciar la voz. Permite el acceso al micrófono y vuelve a intentarlo.", "Impossible de démarrer la voix. Autorisez le microphone et réessayez."),
      navChat: l("الدردشة", "Charla", "Discussion"), navMenu: l("القائمة", "Menú", "Menu"), navTable: table, navBill: l("الحساب", "Cuenta", "Addition"),
      menuTitle: l("القائمة", "Menú", "Menu"), searchDishes: l("البحث عن طبق", "Buscar platos", "Rechercher un plat"), clearSearch: l("مسح", "Borrar", "Effacer"),
      filters: l("عوامل التصفية", "Filtros", "Filtres"), vegVegan: l("نباتي / نباتي صرف", "Vegetariano / vegano", "Végétarien / végan"),
      hideAllergens: l("إخفاء مسببات الحساسية", "Ocultar mis alérgenos", "Masquer mes allergènes"),
      allergenPickerTitle: l("مسببات الحساسية لإخفائها", "Alérgenos a ocultar", "Allergènes à masquer"),
      allergenPickerNote: l("يظل هذا الاختيار في هذه الزيارة فقط ولا يُحفظ. الأطباق غير المؤكدة ليست مثبتة كآمنة.", "Esta elección solo dura esta visita y no se guarda. Los platos sin verificar no están demostrados como seguros.", "Ce choix dure uniquement cette visite et n’est pas enregistré. Les plats non vérifiés ne sont pas prouvés sûrs."),
      allergenFilterHint: l("افصل مسببات الحساسية بفواصل. تُخفى المطابقات في القائمة فقط. اسأل الطاقم قبل الطلب.", "Separa los alérgenos con comas. Solo se ocultan las coincidencias de la lista. Consulta al personal antes de pedir.", "Séparez les allergènes par des virgules. Seules les correspondances avec la liste sont masquées. Vérifiez auprès du personnel avant de commander."),
      allergensUnverified: l("الحساسية غير مؤكدة — اسأل الطاقم", "Alérgenos sin verificar. Consulta al personal.", "Allergènes non vérifiés. Consultez le personnel."),
      allergensPartial: l("القائمة غير مكتملة — اسأل الطاقم", "Lista incompleta. Consulta al personal.", "Liste incomplète. Consultez le personnel."),
      dishAllergens: (names) => l(`مسببات الحساسية في الطبق: ${names}`, `Alérgenos del plato: ${names}`, `Allergènes du plat : ${names}`),
      hideAllergensUnsafe: l("الأطباق المتبقية غير المؤكدة أو بلا قائمة ليست مثبتة كآمنة.", "Los platos restantes sin verificar no están demostrados como seguros.", "Les plats restants non vérifiés ne sont pas prouvés sûrs."),
      billNotCharged: l("لم يتم الخصم", "No cobrado", "Non débité"),
      shareAskPrompt: l("من يشارك هذا الطبق؟ الجميع أم ضيوف محددون؟", "¿Quién comparte este plato? ¿Todos o personas concretas?", "Qui partage ce plat ? Tout le monde ou certains convives ?"),
      allocationShare: (name, amount) => `${name} · ${amount}`,
      add: l("إضافة", "Añadir", "Ajouter"), reviewOrder: l("مراجعة", "Revisar", "Vérifier"),
      cartEmptyBar: l("الطلب فارغ", "Tu pedido está vacío", "Commande vide"),
      cartSummary: (n, total) => `${n} ${l("أصناف", n === 1 ? "artículo" : "artículos", n === 1 ? "article" : "articles")} · ${total}`,
      noDishesMatch: l("لا توجد نتائج", "Sin resultados", "Aucun résultat"),
      onlyLeft: (n) => l(`بقي ${n}`, `Quedan ${n}`, `Il en reste ${n}`),
      quantity: l("الكمية", "Cantidad", "Quantité"), decreaseQuantity: l("تقليل الكمية", "Reducir cantidad", "Réduire la quantité"), increaseQuantity: l("زيادة الكمية", "Aumentar cantidad", "Augmenter la quantité"),
      editDish: l("تعديل", "Editar", "Modifier"), removeDish: l("إزالة", "Eliminar", "Supprimer"), forTheTable, kitchenNote, kitchenNoteLabel: kitchenNote,
      allergyFlag, allergyFlagNotice,
      allergyFlagAuto: l("يُرسل هذا الطبق إلى مدير الوردية للموافقة.", "Este plato se envía al responsable de turno para su aprobación.", "Ce plat est soumis au responsable de service pour validation."),
      allergyFlagDetail: l("تنبيه حساسية لهذا الطبق", "Alerta de alergia para este plato", "Alerte allergie pour ce plat"),
      allergyAllergens: l("ما مسببات الحساسية؟", "¿Qué alérgenos?", "Quels allergènes ?"),
      allergyTextLabel: l("حساسية أخرى (غير مؤكدة)", "Otra alergia (sin verificar)", "Autre allergie (non vérifiée)"),
      allergyTextHint: l("للمراجعة من الطاقم فقط. لا تتم المطابقة تلقائيًا.", "Para el personal. No se comprueba automáticamente.", "Pour le personnel. Aucune vérification automatique."),
      allergenLabels: {
        sesame: l("سمسم", "Sésamo", "Sésame"), gluten: l("غلوتين", "Gluten", "Gluten"), egg: l("بيض", "Huevo", "Œuf"), milk: l("حليب", "Leche", "Lait"),
        fish: l("سمك", "Pescado", "Poisson"), soy: l("صويا", "Soja", "Soja"), "tree-nuts": l("مكسرات", "Frutos secos", "Fruits à coque"), nuts: l("مكسرات", "Frutos secos", "Noix"),
        peanut: l("فول سوداني", "Cacahuete", "Arachide"), peanuts: l("فول سوداني", "Cacahuetes", "Arachides"), shellfish: l("قشريات", "Mariscos", "Crustacés"),
        celery: l("كرفس", "Apio", "Céleri"), mustard: l("خردل", "Mostaza", "Moutarde"), lupin: l("ترمس", "Altramuz", "Lupin"),
        molluscs: l("رخويات", "Moluscos", "Mollusques"), sulphites: l("كبريتيت", "Sulfitos", "Sulfites"), wheat: l("قمح", "Trigo", "Blé"),
      },
      dietaryLabels: { vegan: l("نباتي صرف", "Vegano", "Végan"), vegetarian: l("نباتي", "Vegetariano", "Végétarien"), "gluten-free": l("خال من الغلوتين", "Sin gluten", "Sans gluten"), dairy: l("ألبان", "Lácteos", "Laitages"), fish: l("سمك", "Pescado", "Poisson"), pescatarian: l("نباتي مع السمك", "Pescetariano", "Pescétarien") },
      options: l("خيارات", "Opciones", "Options"), requiredChoice: (n) => `${required} ${n}`, requiredChoiceRange: (a, b) => `${required} ${a}–${b}`,
      optionalChoice: l("اختياري", "Opcional", "Facultatif"), chooseRequired: l("اختر الخيارات المطلوبة.", "Elige las opciones obligatorias.", "Sélectionnez les options obligatoires."),
      optionLimit: l("بلغت حد الخيارات.", "Límite de opciones alcanzado.", "Limite de choix atteinte."),
      dishOutOfStock: l("نفد هذا الطبق", "Plato agotado", "Plat épuisé"), unavailableItem: l("غير متاح", "No disponible", "Indisponible"),
      askGaia: l("اسأل غايا", "Preguntar a GAIA", "Demander à GAIA"), askGaiaPrompt: (name) => l(`ماذا عن ${name}؟`, `Háblame de ${name}`, `Parlez-moi de ${name}`),
      addToOrder, addToOrderPriced: (p) => `${addToOrder} · ${p}`, updateDish, updateDishPriced: (p) => `${updateDish} · ${p}`,
      addedDish: (n) => l(`أُضيف ${n}`, `Añadido: ${n}`, `Ajout : ${n}`), addedForTable: (n) => `${forTheTable} · ${n}`,
      removedDish: (n) => l(`أُزيل ${n}`, `Eliminado: ${n}`, `Suppression : ${n}`), updatedDishQuantity: (n, q) => `${q} × ${n}`, updatedDish: (n) => l(`تحديث ${n}`, `Actualizado: ${n}`, `Modification : ${n}`),
      adding: l("إضافة…", "Añadiendo…", "Ajout…"), yourOrder: l("طلبك", "Tu pedido", "Votre commande"), unsentCart, orderEmpty: l("لا أصناف بعد", "Sin artículos", "Aucun article"),
      submitOrder: l("تأكيد وإرسال", "Confirmar y enviar", "Confirmer et envoyer"), submittingOrder: l("جارٍ الإرسال…", "Enviando…", "Envoi…"),
      orderFailed: l("تعذر تحديث الطلب.", "No se pudo actualizar el pedido.", "Impossible de modifier la commande."),
      drinkTiming: l("متى تصل المشروبات؟", "¿Cuándo servimos las bebidas?", "Quand servir les boissons ?"),
      whichDrink: l("أي مشروب تقصدون؟", "¿A qué bebida te refieres?", "De quelle boisson parlez-vous ?"),
      drinkTimingEach: l("اختاروا موعد كل مشروب", "Elige el momento de cada bebida", "Choisissez le moment de chaque boisson"),
      drinkTimingAll: l("موعد واحد لكل المشروبات (اختياري)", "Un mismo momento para todas las bebidas (opcional)", "Un même moment pour toutes les boissons (facultatif)"),
      drinkNow: l("الآن", "Ahora", "Maintenant"), drinkWithStarters: l("مع المقبلات", "Con los entrantes", "Avec les entrées"), drinkWithMains: l("مع الأطباق الرئيسية", "Con los principales", "Avec les plats"),
      tableBill: l("حساب الطاولة", "Cuenta de la mesa", "Addition de la table"),
      billFigureTotal: (a) => `${l("المجموع", "Total", "Total")} ${a}`, billFigurePaid: (a) => `${l("المدفوع", "Pagado", "Réglé")} ${a}`, billFigureLeft: (a) => `${l("المتبقي", "Restante", "Solde")} ${a}`,
      selectDiner: name => l(`اختيار كل الأصناف المستحقة لـ ${name}`, `Seleccionar todos los artículos pendientes de ${name}`, `Sélectionner tous les articles à payer pour ${name}`),
      payMyShare: l("دفع حصتي", "Pagar mi parte", "Payer ma part"), payForOthers: l("الدفع للآخرين", "Pagar por otros", "Payer pour les autres"),
      payRemainingBalance: (a) => `${l("دفع الباقي", "Pagar saldo", "Payer le solde")} (${a})`, payChosen: (a) => `${pay} ${a}`, payHeading: (a, s) => `${pay} ${a} (${s})`,
      payScopeMine: l("حصتي", "mi parte", "ma part"), payScopeSelection: l("المحدد", "selección", "sélection"), payScopeRemainder: l("الباقي", "saldo", "solde"),
      callRunnerCash: (a) => `${l("طلب تحصيل نقدي", "Solicitar cobro en efectivo", "Demander l’encaissement en espèces")} (${a})`,
      preparation: l("التحضير", "Preparación", "Préparation"), selectToSplit: l("اختاروا الأصناف لحساب منفصل", "Elige los artículos para una cuenta separada", "Sélectionnez les articles pour une addition séparée"),
      splitBillTitle: l("حساب الأصناف المحددة", "Cuenta de la selección", "Addition de la sélection"), saveSplitBill: l("حفظ حساب منفصل", "Guardar cuenta separada", "Enregistrer la part"),
      savedSplitBill: l("الأصناف المحجوزة", "Artículos reservados", "Articles réservés"), cancelHold: l("إلغاء الحجز", "Cancelar reserva", "Annuler la réservation"),
      demoPay, demoPayTitle: demoPay, demoPayNote: l("لا حاجة لبيانات بطاقة. لا يُخصم أي مال.", "Sin datos de tarjeta ni cargos reales.", "Aucune donnée bancaire, aucun débit réel."),
      demoPaid: l("نجحت المحاكاة دون خصم فعلي.", "Pago simulado correcto. Sin cargo real.", "Simulation réussie. Aucun débit réel."),
      cash: l("نقدًا", "Efectivo", "Espèces"),
      visitEnded: l("انتهت زيارتك.", "Tu visita ha terminado.", "Votre visite est terminée."),
    receiptTitle: l("شكرًا", "Gracias", "Merci"), receiptMethod: (n) => `${demoPay} ···· ${n}`,
      receiptOthers: l("لا يزال هناك رصيد مستحق.", "Queda saldo pendiente.", "Il reste un solde à payer."), receiptTablePaid: l("سُدّد حساب الطاولة. سيقوم الطاقم بتنظيفها.", "La cuenta de la mesa está pagada. El personal la recogerá.", "L’addition de la table est réglée. Le personnel viendra la débarrasser."),
      receiptOpenBill: l("العودة للحساب", "Volver a la cuenta", "Retour à l’addition"), billOpen: l("مفتوح", "Pendiente", "À payer"), billReserved: l("محجوز", "Reservado", "Réservé"),
      billWaiting: l("بانتظار الرنر", "Esperando al runner", "En attente du runner"), billPaid: l("مدفوع", "Pagado", "Payé"),
      cashWaiting: l("سيأتي الطاقم لتحصيل النقد.", "El personal recogerá el efectivo.", "Le personnel viendra encaisser."), cancelCash: l("إلغاء طلب الدفع نقدًا", "Cancelar cobro", "Annuler l’encaissement"),
      billUnavailable: l("تعذر تحديث الحساب. يبقى الدفع متوقفًا حتى تحميله.", "No se pudo actualizar la cuenta. El pago queda desactivado hasta que se cargue.", "Impossible d’actualiser l’addition. Le paiement reste désactivé jusqu’à son chargement."),
      serviceRequests: l("طلبات الخدمة", "Solicitudes", "Services"), serviceHelp: l("كيف نساعدك؟", "¿Cómo podemos ayudar?", "Besoin d’aide ?"),
      serviceWater: l("ماء", "Agua", "Eau"), serviceNapkins: l("مناديل", "Servilletas", "Serviettes"), serviceStaff: l("الطاقم", "Personal", "Équipe"),
      serviceCutlery: l("أدوات المائدة", "Cubiertos", "Couverts"), serviceHighChair: l("كرسي أطفال", "Trona", "Chaise haute"), serviceTakeaway: l("علبة سفري", "Para llevar", "Boîte à emporter"),
      serviceSomethingElse: l("شيء آخر", "Otra cosa", "Autre chose"), serviceMine, serviceMineCount: (n) => `${serviceMine} (${n})`,
      serviceMineEmpty: l("لا طلبات بعد", "Sin solicitudes", "Aucune demande"), serviceSent: l("أُرسل", "Enviado", "Envoyé"), serviceDone: l("تم", "Listo", "Terminé"),
      serviceBack, serviceCancel: l("إلغاء", "Cancelar", "Annuler"), serviceJustNow: l("الآن", "Ahora", "À l’instant"), serviceMinutesAgo: (n) => l(`منذ ${n} د`, `Hace ${n} min`, `Il y a ${n} min`),
      serviceFailed: l("تعذر إرسال الطلب", "No se pudo enviar la solicitud", "Échec de l’envoi"), serviceBillRequest: l("طلب الحساب", "Pedir la cuenta", "Demander l’addition"),
      serviceMissing: l("صنف ناقص", "Falta un artículo", "Article manquant"), serviceReturn: l("إرجاع طبق", "Devolver plato", "Retourner un plat"), serviceReport: l("إبلاغ الطاقم", "Avisar al personal", "Prévenir l’équipe"),
      serviceBill: l("الحساب", "Cuenta", "Addition"), serviceOther: l("أخرى", "Otro", "Autre"),
      serviceNoteLabel: l("ملاحظة", "Nota", "Note"), serviceOtherNote: l("ملاحظة للطاقم", "Nota para el personal", "Note pour le personnel"), serviceSubmit: l("إرسال", "Enviar", "Envoyer"),
      serviceSendNote: l("إرسال", "Enviar", "Envoyer"), serviceNew: l("طلب جديد", "Nueva solicitud", "Nouvelle demande"),
      tableView: {
        courseStarter: l("المقبلات", "Entrante", "Entrée"), courseMain: l("الطبق الرئيسي", "Plato principal", "Plat principal"),
        courseDessert: l("الحلوى", "Postre", "Dessert"), sharedAdded: l("أُضيف للطاولة", "Añadido para la mesa", "Ajouté pour la table"),
        empty: l("لا أحد على الطاولة بعد.", "Aún no hay nadie en la mesa.", "Personne à la table pour le moment."),
        guestFallback: l("ضيف", "Comensal", "Convive"), waitingConfirm: l("لم تُرسل طلبات بعد.", "Aún no se ha enviado nada.", "Rien n’a encore été envoyé."),
        sentToStation: (station) => l(`أُرسل إلى ${station}`, `Enviado a ${station}`, `Envoyé à ${station}`),
        startersKitchen: l("المقبلات قيد التحضير", "Entrantes en preparación", "Entrées en préparation"),
        mainsKitchen: l("الأطباق الرئيسية قيد التحضير", "Platos principales en preparación", "Plats en préparation"),
        dessertKitchen: l("الحلوى قيد التحضير", "Postres en preparación", "Desserts en préparation"),
        alcoholHold: l("بانتظار موافقة المدير على الكحول", "Alcohol pendiente de aprobación del gerente", "Alcool en attente d’accord du responsable"),
        alcoholReview: l("الكحول يتطلب موافقة المدير", "Alcohol sujeto a aprobación", "Alcool soumis à validation"),
        orderedBy: (n) => l(`طلبه ${n}`, `Pedido por ${n}`, `Commande passée par ${n}`),
        noSharedImage: l("طبق", "Plato", "Plat"), shareCount: (n) => l(n === 1 ? "ضيف واحد" : `${n} ضيوف`, n === 1 ? "1 comensal" : `${n} comensales`, n === 1 ? "1 convive" : `${n} convives`),
        sharedSplit: (n, each) => l(`مشترك بين ${n} · ${each} لكل شخص`, `Entre ${n} · ${each} por persona`, `À ${n} · ${each} par personne`),
        paidShares: (n, total) => l(`${n}/${total} مدفوع`, `${n}/${total} pagado`, `${n}/${total} réglé`),
        allocationLocked: l("التقسيم مقفل: حصة محجوزة أو مدفوعة", "Reparto bloqueado: parte reservada o pagada", "Partage verrouillé : part réservée ou payée"),
        allocationChanged: l("تغيّر التقسيم. أغلقه وافتحه مجددًا لمراجعة الحصص.", "El reparto ha cambiado. Ciérralo y vuelve a abrirlo para revisar las partes.", "Le partage a changé. Fermez-le puis rouvrez-le pour vérifier les parts."),
        allocationUnlocked: l("يمكن تعديل التقسيم", "Reparto modificable", "Partage modifiable"),
        editAllocation: l("تعديل التقسيم", "Cambiar reparto", "Modifier le partage"),
        allocationTitle: l("من يشارك الطبق؟", "¿Quién comparte el plato?", "Qui partage le plat ?"),
        allocationAll: l("الجميع", "Todos", "Tout le monde"), allocationSome: l("ضيوف محددون", "Elegir personas", "Choisir les convives"),
        saveAllocation: l("حفظ التقسيم", "Guardar reparto", "Enregistrer le partage"), closeAllocation: l("إغلاق", "Cerrar", "Fermer"),
        loading: l("تحميل الطاولة…", "Cargando mesa…", "Chargement de la table…"), unavailable: l("تعذر تحميل الطاولة", "Mesa no disponible", "Table indisponible"), retry,
        participants: l("الضيوف", "Comensales", "Convives"), sharedTitle: forTheTable, addingShared: l("اختر طبقًا للطاولة", "Elige un plato para compartir", "Choisir un plat à partager"),
        addShared: l("إضافة طبق للطاولة", "Añadir plato compartido", "Ajouter un plat à partager"), cancelShared: l("العودة إلى الطاولة", "Volver a la mesa", "Retour à la table"), sharedEmpty: l("لا أطباق مشتركة", "Sin platos compartidos", "Aucun plat partagé"),
        statusChoosing: l("يختار…", "Eligiendo…", "En cours de choix…"), statusConfirmed: l("مؤكد", "Confirmado", "Confirmé"), statusSent: l("أُرسل", "Enviado", "Envoyé"), statusReady: l("جاهز", "Listo", "Prêt"), statusServed: l("قُدّم", "Servido", "Servi"),
        dishHeld: l("معلق", "En espera", "En attente"), dishPending: l("أُرسل", "Enviado", "Envoyé"), dishProgress: l("قيد التحضير", "En preparación", "En préparation"), dishReady: l("جاهز", "Listo", "Prêt"), dishServed: l("قُدّم", "Servido", "Servi"),
        dishCancelled: l("ملغى", "Cancelado", "Annulé"), waitingForTiming: l("بانتظار موعد التقديم", "En espera del momento de servir", "En attente du moment de servir"), approvalPending: l("بانتظار المدير", "Pendiente de aprobación", "En attente de validation"), approvalRejected: l("مرفوض", "Rechazado", "Refusé"),
        approvalRejectedReason: (reason) => l(`مرفوض: ${reason}`, `Rechazado: ${reason}`, `Refusé : ${reason}`),
        approvalRejectedAskStaff: l("لم تتم الموافقة على هذا الصنف. يمكنكم سؤال الطاقم.", "Este plato no fue aprobado. Puedes preguntar al personal.", "Cet article n’a pas été validé. Vous pouvez demander au personnel."),
        approvalRejectedAlternative: (name) => l(`من القائمة: ${name}`, `De la carta: ${name}`, `Sur la carte : ${name}`),
        startersConfirm: l("يؤكد كل ضيف طلبه", "Cada persona confirma su pedido", "Chacun confirme sa commande"), startersConfirmNote: l("يُرسل الطلب عند التأكيد.", "Se envía al confirmar.", "Envoi dès confirmation."),
        allergyFlag, allergyFlagHold: l("تنبيه حساسية، بانتظار المدير", "Alerta de alergia, esperando al responsable", "Alerte allergie, en attente du responsable"),
        allergy: (s) => l(`مسببات الحساسية في الطبق: ${s}`, `Alérgenos del plato: ${s}`, `Allergènes du plat : ${s}`),
        allergyReview: (s) => l(`مسببات الحساسية في الطبق: ${s}`, `Alérgenos del plato: ${s}`, `Allergènes du plat : ${s}`),
        orderOf: (n) => l(`طلب ${n}`, `Pedido de ${n}`, `Commande de ${n}`), myOrder: l("طلبي", "Mi pedido", "Ma commande"), notSent: unsentCart,
        unsentTotal: l("مجموع ما لم يُرسل", "Total sin enviar", "Total non envoyé"), backToGuests: l("العودة إلى الضيوف", "Volver a los comensales", "Retour aux convives"),
      },
    },
  };
}

export const MESSAGES: Record<Locale, Messages> = { he, en, ru, ar: guestMessages("ar"), es: guestMessages("es"), fr: guestMessages("fr") };
