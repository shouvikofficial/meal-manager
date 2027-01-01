/* English / Bangla for the whole app.
   Keys are the easy-English UI sentences; {name}-style parts are filled in.
   Bangla is the default; the choice is saved on this device.
   In Bangla every number shown uses Bangla digits (০১২৩৪৫৬৭৮৯):
   amounts ৳১,২৩০, counts, dates, phone numbers, codes. Values stored
   and copied stay in English digits, and typing either digit set in
   a number field works (it is converted back before saving). */

export type Lang = "en" | "bn";

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
/** English digits → Bangla digits; everything else untouched. */
export const toBanglaDigits = (v: string | number): string =>
  String(v).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
/** Bangla digits → English digits, for values the user typed/pasted. */
export const toEnglishDigits = (v: string | number): string =>
  String(v).replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
/** Show a number in the current language's digits. */
export const localizeDigits = (lang: Lang, v: string | number): string =>
  lang === "bn" ? toBanglaDigits(v) : String(v);

export const BN: Record<string, string> = {
  // brand / nav
  "Flat money, made easy": "ফ্ল্যাটের হিসাব, সহজে",
  "Flat money, clear and fair for everyone": "সবার জন্য ফ্ল্যাটের হিসাব পরিষ্কার ও ন্যায্য",
  "Flat money, clear and fair for everyone.": "সবার জন্য ফ্ল্যাটের হিসাব পরিষ্কার ও ন্যায্য।",
  "Home": "হোম",
  "Add purchase": "কেনাকাটা যোগ",
  "Purchases": "কেনাকাটা",
  "Due money": "বাকি টাকা",
  "Monthly": "মাসিক",
  "History": "ইতিহাস",
  "Members": "সদস্য",
  "Add": "যোগ",
  "Due": "বাকি",
  "More": "আরও",
  "Main": "প্রধান",
  "Switch flat": "ফ্ল্যাট বদলান",
  "Log out": "লগ আউট",
  "Main manager": "প্রধান ম্যানেজার",
  "Manager": "ম্যানেজার",
  "Member": "সদস্য",
  "{count} flats": "{count}টি ফ্ল্যাট",
  "Switch": "বদলান",
  "Your flat": "আপনার ফ্ল্যাট",
  "Loading Flat Manager": "Flat Manager লোড হচ্ছে",
  "{count} payment waiting for you": "আপনার জন্য {count}টি পেমেন্ট অপেক্ষায়",
  "{count} payments waiting for you": "আপনার জন্য {count}টি পেমেন্ট অপেক্ষায়",
  "You have due money": "আপনার বাকি টাকা আছে",
  "No internet connection. Please try again.": "ইন্টারনেট সংযোগ নেই। আবার চেষ্টা করুন।",
  "No internet — showing last saved information":
    "ইন্টারনেট নেই — শেষ সংরক্ষিত তথ্য দেখাচ্ছে",
  "You can look at everything. Changes need internet.":
    "সবকিছু দেখতে পারবেন। বদল করতে ইন্টারনেট লাগবে।",
  "No internet. Changes need internet — please try again when internet is back.":
    "ইন্টারনেট নেই। বদল করতে ইন্টারনেট লাগবে — ইন্টারনেট ফিরলে আবার চেষ্টা করুন।",
  "Internet is back. Information is fresh now.":
    "ইন্টারনেট ফিরেছে। তথ্য এখন নতুন।",
  "Close message": "বার্তা বন্ধ করুন",
  "Close": "বন্ধ করুন",
  "Cancel": "বাতিল",
  "Yes": "হ্যাঁ",
  "Delete": "মুছুন",
  "Save": "সংরক্ষণ",
  "Back": "পেছনে",
  "Continue": "চালিয়ে যান",
  "Language": "ভাষা",

  // confirm dialog
  "Log out?": "লগ আউট করবেন?",
  "You will need your email and password to log in again.":
    "আবার লগ ইন করতে আপনার ইমেইল ও পাসওয়ার্ড লাগবে।",
  "For safety, write your own login password. Only then this will be done.":
    "নিরাপত্তার জন্য আপনার নিজের লগইন পাসওয়ার্ড লিখুন। তারপরই কাজটি হবে।",
  "Your password": "আপনার পাসওয়ার্ড",
  "Write your password": "আপনার পাসওয়ার্ড লিখুন",
  "You did not get the money?": "আপনি টাকা পাননি?",
  "The due will stay. The other person can pay again.":
    "বাকি থেকে যাবে। অন্যজন আবার টাকা দিতে পারবে।",
  "Yes, I did not get it": "হ্যাঁ, পাইনি",

  // set new password / auth hero
  "Set a new password": "নতুন পাসওয়ার্ড দিন",
  "Hello, {name}. Your one-time code worked. Now make a new password only you know.":
    "হ্যালো, {name}। আপনার একবারের কোড কাজ করেছে। এখন এমন নতুন পাসওয়ার্ড দিন যা শুধু আপনি জানেন।",
  "New password": "নতুন পাসওয়ার্ড",
  "Make a password only you know": "শুধু আপনি জানেন এমন পাসওয়ার্ড দিন",
  "Write the new password again": "নতুন পাসওয়ার্ড আবার লিখুন",
  "Same password again": "একই পাসওয়ার্ড আবার",
  "Save new password": "নতুন পাসওয়ার্ড সংরক্ষণ",
  "Add what you bought. The price is split equally. See who will pay whom — no confusion, no notebook.":
    "যা কিনেছেন যোগ করুন। দাম সমান ভাগ হবে। কে কাকে টাকা দেবে দেখুন — কোনো ঝামেলা নেই, খাতা লাগবে না।",
  "Private for your flat. Only flatmates with the invite code can join.":
    "শুধু আপনার ফ্ল্যাটের জন্য। ইনভাইট কোড থাকলেই ফ্ল্যাটমেট যোগ দিতে পারবে।",

  // flat dialog
  "Join another flat": "আরেকটি ফ্ল্যাটে যোগ দিন",
  "Create a new flat": "নতুন ফ্ল্যাট তৈরি করুন",
  "Join {name}": "{name}-এ যোগ দিন",
  "One account, all your flats. Tap a flat to open it.":
    "একটি অ্যাকাউন্টেই আপনার সব ফ্ল্যাট। খুলতে ফ্ল্যাটে ট্যাপ করুন।",
  "Choose your name in this flat.": "এই ফ্ল্যাটে আপনার নাম বেছে নিন।",
  "Write the flat invite code. Ask manager for the code.":
    "ফ্ল্যাটের ইনভাইট কোড লিখুন। কোডের জন্য ম্যানেজারকে জিজ্ঞেস করুন।",
  "You will be the main manager. Then invite flatmates with a code.":
    "আপনি প্রধান ম্যানেজার হবেন। তারপর কোড দিয়ে ফ্ল্যাটমেটদের ডাকুন।",
  "Flat invite code": "ফ্ল্যাটের ইনভাইট কোড",
  "Write the code here": "কোডটি এখানে লিখুন",
  "Your name in this flat": "এই ফ্ল্যাটে আপনার নাম",
  "Write your name": "আপনার নাম লিখুন",
  "Join this flat": "এই ফ্ল্যাটে যোগ দিন",
  "Flat name": "ফ্ল্যাটের নাম",
  "Example: Dhaka Flat, Sunrise Mess": "উদাহরণ: Dhaka Flat, Sunrise Mess",
  "Create my flat": "আমার ফ্ল্যাট তৈরি করুন",

  // auth
  "Forgot password?": "পাসওয়ার্ড ভুলে গেছেন?",
  "Welcome back": "আবার স্বাগতম",
  "Restore from backup": "ব্যাকআপ থেকে ফিরিয়ে আনুন",
  "Create your account": "আপনার অ্যাকাউন্ট তৈরি করুন",
  "No problem. Your flat manager can help you.":
    "সমস্যা নেই। আপনার ফ্ল্যাট ম্যানেজার সাহায্য করতে পারবেন।",
  "Log in with your email and password.": "আপনার ইমেইল ও পাসওয়ার্ড দিয়ে লগ ইন করুন।",
  "Start your own flat, join with an invite code, or restore a backup.":
    "নিজের ফ্ল্যাট শুরু করুন, ইনভাইট কোড দিয়ে যোগ দিন, অথবা ব্যাকআপ ফিরিয়ে আনুন।",
  "You will be the main manager. Then invite your flatmates with a code.":
    "আপনি প্রধান ম্যানেজার হবেন। তারপর কোড দিয়ে ফ্ল্যাটমেটদের ডাকুন।",
  "Your backup becomes a new flat. You will be the main manager.":
    "আপনার ব্যাকআপ নতুন ফ্ল্যাট হবে। আপনি প্রধান ম্যানেজার হবেন।",
  "Main manager account — no code needed. Use the main manager email.":
    "প্রধান ম্যানেজারের অ্যাকাউন্ট — কোড লাগবে না। প্রধান ম্যানেজারের ইমেইল ব্যবহার করুন।",
  "Choose your name, then write your email and password.":
    "আপনার নাম বেছে নিন, তারপর ইমেইল ও পাসওয়ার্ড লিখুন।",
  "First write the flat invite code. Ask manager for the code.":
    "প্রথমে ফ্ল্যাটের ইনভাইট কোড লিখুন। কোডের জন্য ম্যানেজারকে জিজ্ঞেস করুন।",
  "Log in or create account": "লগ ইন অথবা অ্যাকাউন্ট তৈরি",
  "Log in": "লগ ইন",
  "Create account": "অ্যাকাউন্ট তৈরি",
  "For you and your flatmates. You are the main manager.":
    "আপনি ও আপনার ফ্ল্যাটমেটদের জন্য। আপনি প্রধান ম্যানেজার।",
  "Join a flat with invite code": "ইনভাইট কোড দিয়ে ফ্ল্যাটে যোগ দিন",
  "Most used": "সবচেয়ে বেশি ব্যবহৃত",
  "Your flat is already here. Ask manager for the code.":
    "আপনার ফ্ল্যাট এখানেই আছে। কোডের জন্য ম্যানেজারকে জিজ্ঞেস করুন।",
  "Start a new flat from your backup file.": "ব্যাকআপ ফাইল থেকে নতুন ফ্ল্যাট শুরু করুন।",
  "I am the main manager": "আমি প্রধান ম্যানেজার",
  "Your name": "আপনার নাম",
  "Choose backup file": "ব্যাকআপ ফাইল বেছে নিন",
  "Choose the backup file you downloaded from Flat Manager.":
    "Flat Manager থেকে ডাউনলোড করা ব্যাকআপ ফাইলটি বেছে নিন।",
  "It becomes a new flat. No other flat will change.":
    "এটি নতুন ফ্ল্যাট হবে। অন্য কোনো ফ্ল্যাট বদলাবে না।",
  "Backup from {date} · {purchases} purchases · {payments} payments":
    "{date}-এর ব্যাকআপ · {purchases}টি কেনাকাটা · {payments}টি পেমেন্ট",
  "Members: {names}": "সদস্য: {names}",
  "none": "কেউ নেই",
  "Ask manager for the flat invite code. You need it one time to join the flat.":
    "ফ্ল্যাটের ইনভাইট কোডের জন্য ম্যানেজারকে জিজ্ঞেস করুন। ফ্ল্যাটে যোগ দিতে একবারই লাগবে।",
  "Choose your name": "আপনার নাম বেছে নিন",
  "Tap your name, or write your name below.":
    "আপনার নামে ট্যাপ করুন, অথবা নিচে নিজের নাম লিখুন।",
  "Ask your flat manager. The manager can give you a one-time code from Members.":
    "আপনার ফ্ল্যাট ম্যানেজারকে জিজ্ঞেস করুন। ম্যানেজার সদস্য পেজ থেকে একবারের কোড দিতে পারবেন।",
  "Then log in with your email and that code, and set a new password.":
    "তারপর ইমেইল ও সেই কোড দিয়ে লগ ইন করে নতুন পাসওয়ার্ড দিন।",
  "Back to log in": "লগ ইনে ফিরুন",
  "Your email (main manager email)": "আপনার ইমেইল (প্রধান ম্যানেজারের ইমেইল)",
  "Your email": "আপনার ইমেইল",
  "Example: you@example.com": "উদাহরণ: you@example.com",
  "Create a password": "পাসওয়ার্ড তৈরি করুন",
  "Write your password or one-time code": "পাসওয়ার্ড অথবা একবারের কোড লিখুন",
  "Already have an account? Use the same email and password — you will join with the same account.":
    "আগে থেকে অ্যাকাউন্ট আছে? একই ইমেইল ও পাসওয়ার্ড ব্যবহার করুন — একই অ্যাকাউন্টেই যোগ দেবেন।",
  "Create my flat from backup": "ব্যাকআপ থেকে আমার ফ্ল্যাট তৈরি করুন",
  "Create my account": "আমার অ্যাকাউন্ট তৈরি করুন",
  "Please wait…": "একটু অপেক্ষা করুন…",
  "Email remembered on this device.": "এই ডিভাইসে ইমেইল মনে রাখা হয়েছে।",
  "Please write a correct email.": "সঠিক ইমেইল লিখুন।",
  "Please write your password.": "আপনার পাসওয়ার্ড লিখুন।",
  "Password must be at least 6 letters or numbers.":
    "পাসওয়ার্ড অন্তত ৬টি অক্ষর বা সংখ্যা হতে হবে।",
  "Weak password": "দুর্বল পাসওয়ার্ড",
  "Fair password": "মোটামুটি পাসওয়ার্ড",
  "Good password": "ভালো পাসওয়ার্ড",
  "Strong password": "শক্তিশালী পাসওয়ার্ড",
  "Use letters and numbers for a stronger password.":
    "শক্তিশালী পাসওয়ার্ডের জন্য অক্ষর ও সংখ্যা ব্যবহার করুন।",

  // reset code modal
  "One-time code for {name}": "{name}-এর একবারের কোড",
  "Give this code to {name}. It works one time only, for 24 hours. He logs in with his email and this code instead of his password.":
    "এই কোডটি {name}-কে দিন। এটি একবারই কাজ করবে, ২৪ ঘণ্টার জন্য। সে পাসওয়ার্ডের বদলে ইমেইল ও এই কোড দিয়ে লগ ইন করবে।",
  "Copy code": "কোড কপি করুন",
  "Done": "হয়ে গেছে",
  "Code copied.": "কোড কপি হয়েছে।",
  "Long-press the code to copy it.": "কপি করতে কোডে লং-প্রেস করুন।",

  // balance
  "Due {amount}": "বাকি {amount}",
  "Will get back {amount}": "ফেরত পাবেন {amount}",
  "No due": "বাকি নেই",

  // More page
  "Sections": "বিভাগ",
  "Your flats": "আপনার ফ্ল্যাট",
  "Current flat": "এখন এই ফ্ল্যাটে",
  "Flat options": "ফ্ল্যাটের অপশন",
  "Remove this flat": "এই ফ্ল্যাট সরান",
  "You are in this flat now.": "আপনি এখন এই ফ্ল্যাটে আছেন।",
  "Leave": "ছেড়ে দিন",
  "Leave this flat": "এই ফ্ল্যাট ছেড়ে দিন",
  "Leave this flat?": "এই ফ্ল্যাট ছেড়ে দেবেন?",
  "Your purchases, payments and history in {name} will be deleted, and this flat's money will be split again without you. Your account and your other flats will stay.":
    "{name}-এ আপনার কেনাকাটা, পেমেন্ট ও ইতিহাস মুছে যাবে, আর এই ফ্ল্যাটের টাকা আপনাকে ছাড়া আবার ভাগ হবে। আপনার অ্যাকাউন্ট ও অন্য ফ্ল্যাটগুলো থাকবে।",
  "Your purchases, payments and history in {name} will be deleted, and this flat's money will be split again without you. Your account will stay, and you can then create a new flat or join a flat with an invite code.":
    "{name}-এ আপনার কেনাকাটা, পেমেন্ট ও ইতিহাস মুছে যাবে, আর এই ফ্ল্যাটের টাকা আপনাকে ছাড়া আবার ভাগ হবে। আপনার অ্যাকাউন্ট থাকবে, তারপর আপনি নতুন ফ্ল্যাট তৈরি করতে বা ইনভাইট কোড দিয়ে ফ্ল্যাটে যোগ দিতে পারবেন।",
  "Delete this flat": "এই ফ্ল্যাট মুছে ফেলুন",
  "Delete this flat?": "এই ফ্ল্যাট মুছে ফেলবেন?",
  "The whole flat will be deleted for everyone: all purchases, payments and history in {name} will be gone. This cannot be undone. Your account and your other flats will stay.":
    "পুরো ফ্ল্যাট সবার জন্য মুছে যাবে: {name}-এর সব কেনাকাটা, পেমেন্ট ও ইতিহাস চলে যাবে। এটি আর ফিরিয়ে আনা যাবে না। আপনার অ্যাকাউন্ট ও অন্য ফ্ল্যাটগুলো থাকবে।",
  "You are not in any flat now": "আপনি এখন কোনো ফ্ল্যাটে নেই",
  "Hello, {name}. Join a flat with an invite code, or create your own flat. Your account stays the same.":
    "হ্যালো, {name}। ইনভাইট কোড দিয়ে ফ্ল্যাটে যোগ দিন, বা নিজের ফ্ল্যাট তৈরি করুন। আপনার অ্যাকাউন্ট একই থাকবে।",
  "Monthly, History and Members live on the \"More\" page.":
    "মাসিক, ইতিহাস ও সদস্য “আরও” পেজে আছে।",

  // Home
  "Hello, {name}": "হ্যালো, {name}",
  "Here is your flat money today.": "আজ আপনার ফ্ল্যাটের হিসাব এখানে।",
  "Total spent (all time)": "মোট খরচ (সব সময়)",
  "No monthly reset. The total keeps going.": "মাসে হিসাব শূন্য হয় না। মোট চলতেই থাকে।",
  "Your money": "আপনার টাকা",
  "Pay from the Due money section.": "বাকি টাকা বিভাগ থেকে দিন।",
  "Your flatmates will pay you back.": "ফ্ল্যাটমেটরা আপনাকে ফেরত দেবে।",
  "You are fully settled.": "আপনার সব হিসাব মিটে গেছে।",
  "Flatmates": "ফ্ল্যাটমেট",
  "Every purchase is split equally.": "প্রতিটি কেনাকাটা সমান ভাগ হয়।",
  "Please confirm": "নিশ্চিত করুন",
  "Did you get this money?": "আপনি কি এই টাকা পেয়েছেন?",
  "{from} paid you {amount}": "{from} আপনাকে {amount} দিয়েছেন",
  "{from} paid {to} {amount}": "{from} {to}-কে {amount} দিয়েছেন",
  "I got the money": "আমি টাকা পেয়েছি",
  "I did not get it": "আমি পাইনি",
  "I did not get the money": "আমি টাকা পাইনি",
  "I got the money from {name}": "{name}-এর কাছ থেকে টাকা পেয়েছি",
  "I did not get the money from {name}": "{name}-এর কাছ থেকে টাকা পাইনি",
  "Who will pay whom": "কে কাকে টাকা দেবে",
  "Your dues come first. Tap Pay when you have paid.":
    "আপনার বাকি আগে দেখাবে। টাকা দিলে “দিন”-এ ট্যাপ করুন।",
  "All settled": "সব মিটে গেছে",
  "Nobody has any due. Great — the flat money is fully clear.":
    "কারো বাকি নেই। দারুণ — ফ্ল্যাটের হিসাব পুরোপুরি পরিষ্কার।",
  "Everyone": "সবাই",
  "Each flatmate's money right now.": "এখন প্রতিটি ফ্ল্যাটমেটের টাকা।",
  "Add what you bought": "যা কিনেছেন যোগ করুন",

  // Due row
  "{from} will pay {to}": "{from} {to}-কে দেবে",
  "Your due": "আপনার বাকি",
  "You get this": "আপনি এটি পাবেন",
  "Flat due": "ফ্ল্যাটের বাকি",
  "Pay": "দিন",
  "Waiting": "অপেক্ষায়",
  "Waiting {amount}": "অপেক্ষায় {amount}",
  "Mon": "সোম", "Tue": "মঙ্গল", "Wed": "বুধ", "Thu": "বৃহঃ",
  "Fri": "শুক্র", "Sat": "শনি", "Sun": "রবি",
  "Waiting for {name} to confirm {amount}": "{name}-এর নিশ্চিত করার অপেক্ষায় {amount}",
  " · {count} payments": " · {count}টি পেমেন্ট",
  " · You can pay now {amount}": " · এখন দিতে পারবেন {amount}",
  " · {name} can pay now {amount}": " · {name} এখন দিতে পারবে {amount}",
  " · Still to pay {amount}": " · আরও দিতে হবে {amount}",
  " · {name} still to pay {amount}": " · {name}-কে আরও দিতে হবে {amount}",
  " · {amount} extra advance waiting.": " · {amount} অতিরিক্ত অগ্রিম অপেক্ষায় আছে।",
  " · All your due is waiting.": " · আপনার সব বাকি অপেক্ষায় আছে।",
  " · All of {name}'s due is waiting.": " · {name}-এর সব বাকি অপেক্ষায় আছে।",

  // split chooser
  "Split between": "ভাগ হবে যাদের মধ্যে",
  "All flatmates": "সব ফ্ল্যাটমেট",
  "Choose people": "মানুষ বেছে নিন",
  "Choose people for the split": "ভাগের জন্য মানুষ বেছে নিন",
  "Only one person pays for this. Tap a name to add more people.":
    "শুধু একজন এর টাকা দেবে। আরও মানুষ যোগ করতে নামে ট্যাপ করুন।",
  "Tap a name to add or remove that person.":
    "মানুষ যোগ বা বাদ দিতে নামে ট্যাপ করুন।",

  // Add purchase
  "Say it to add": "বলে যোগ করুন",
  "Say item and price, like “Rice 500 taka”": "জিনিস আর দাম বলুন, যেমন “চাল ৫০০ টাকা”",
  "Listening… say item and price": "শুনছি… জিনিস আর দাম বলুন",
  "Say more… {seconds}": "আরও বলুন… {seconds}",
  "Stop": "থামুন",
  "Voice language": "ভয়েসের ভাষা",
  "Again in Bangla… say it": "বাংলায় আবার বলুন",
  "Again in English… say it": "ইংরেজিতে আবার বলুন",
  "Filled from your voice. Please check, then tap Add.":
    "আপনার কথা থেকে বসানো হয়েছে। দেখে নিয়ে যোগ করুন চাপুন।",
  "{count} items from your voice. Check the list, then tap Add all.":
    "আপনার কথা থেকে {count}টি জিনিস। তালিকা দেখে নিয়ে সব যোগ করুন চাপুন।",
  "{count} items from your voice": "আপনার কথা থেকে {count}টি জিনিস",
  "Same split, date and payer for all.":
    "সবার জন্য একই ভাগ, তারিখ ও টাকা দেওয়া মানুষ।",
  "Remove {product}": "{product} বাদ দিন",
  "Add all {count} items": "সব {count}টি যোগ করুন",
  "{count} items · {amount}": "{count}টি জিনিস · {amount}",
  "{count} items added.": "{count}টি জিনিস যোগ হয়েছে।",
  "Some items could not be added. Please try again.":
    "কিছু জিনিস যোগ করা যায়নি। আবার চেষ্টা করুন।",
  "Total": "মোট",
  "Could not hear clearly. Please try again or write it.":
    "ঠিকমতো শোনা যায়নি। আবার বলুন অথবা লিখে দিন।",
  "Voice is not supported in this browser. Please write it.":
    "এই ব্রাউজারে ভয়েস চলবে না। লিখে দিন।",
  "Microphone is blocked. Allow microphone for this site, or write it.":
    "মাইক্রোফোন বন্ধ আছে। এই সাইটের জন্য মাইক্রোফোন Allow করুন, অথবা লিখে দিন।",
  "Writing down what you said…": "আপনার কথা লিখে নিচ্ছি…",
  "Voice is not set up on this phone yet. Please write it.":
    "এই ফোনে ভয়েস এখনো চালু হয়নি। লিখে দিন।",
  "Too many voice tries. Please wait a little, or write it.":
    "অনেকবার ভয়েস চেষ্টা হয়েছে। একটু অপেক্ষা করুন, অথবা লিখে দিন।",
  "Voice could not be written down. Please try again or write it.":
    "ভয়েস লিখে নেওয়া যায়নি। আবার বলুন অথবা লিখে দিন।",
  "Voice needs internet on this phone. Please write it.":
    "এই ফোনে ভয়েসের জন্য ইন্টারনেট লাগবে। লিখে দিন।",
  "Receipt": "রসিদ",
  "Photo received. Reading it now…": "ছবি পেয়েছি। এখন পড়ছি…",
  "The photo did not reach the app. Please choose it from the gallery again.":
    "ছবিটি অ্যাপে আসেনি। গ্যালারি থেকে আবার বেছে নিন।",
  "Something went wrong reading the photo. Please try again, or write it.":
    "ছবি পড়তে সমস্যা হয়েছে। আবার চেষ্টা করুন, অথবা লিখে দিন।",
  "Say it, or photo the receipt": "বলুন, বা রসিদের ছবি দিন",
  "Reading the receipt…": "রসিদ পড়া হচ্ছে…",
  "Photo stays on your phone. First time takes a little time.":
    "ছবি আপনার ফোনেই থাকবে। প্রথমবার একটু সময় লাগবে।",
  "Please choose a photo of the receipt.": "রসিদের একটি ছবি বেছে নিন।",
  "This photo is too big. Please choose a smaller photo.":
    "এই ছবিটি অনেক বড়। ছোট একটি ছবি বেছে নিন।",
  "{count} items from the receipt. Check the list, then tap Add all.":
    "রসিদ থেকে {count}টি জিনিস। তালিকা দেখে নিয়ে সব যোগ করুন চাপুন।",
  "{count} items from the receipt": "রসিদ থেকে {count}টি জিনিস",
  "AI read this receipt. It can make mistakes — please check every item and price carefully before you tap Add.":
    "AI এই রসিদ পড়েছে। ভুল হতে পারে — যোগ করুন চাপার আগে প্রতিটি জিনিস ও দাম ভালো করে দেখে নিন।",
  "Filled from the receipt. Please check, then tap Add.":
    "রসিদ থেকে বসানো হয়েছে। দেখে নিয়ে যোগ করুন চাপুন।",
  "Only the total was found. Write the item name, check, then tap Add.":
    "শুধু মোট টাকা পাওয়া গেছে। জিনিসের নাম লিখে দেখে নিয়ে যোগ করুন চাপুন।",
  "This photo is HEIC and this browser cannot open it. Please take the photo as JPG, or write it.":
    "এই ছবি HEIC, এই ব্রাউজার খুলতে পারছে না। JPG হিসেবে ছবি তুলুন, অথবা লিখে দিন।",
  "Could not read this photo. Take a clear, straight photo, or write it.":
    "এই ছবি পড়া যায়নি। পরিষ্কার, সোজা করে ছবি তুলুন, অথবা লিখে দিন।",
  "Too many receipt tries just now. Please wait a few minutes, then try again — or write it.":
    "এখন অনেকবার রসিদ পড়ার চেষ্টা হয়েছে। কয়েক মিনিট অপেক্ষা করে আবার চেষ্টা করুন — অথবা লিখে দিন।",
  "Today's receipt photo is already used. Please try tomorrow, or write it / say it by voice.":
    "আজকের রসিদের ছবি ইতিমধ্যে ব্যবহার হয়ে গেছে। কাল আবার চেষ্টা করুন, অথবা লিখে দিন / বলে যোগ করুন।",
  "Receipt reading is not working right now. Please write it, or try again later.":
    "রসিদ পড়া এখন কাজ করছে না। লিখে দিন, অথবা পরে আবার চেষ্টা করুন।",
  "No internet, and this photo could not be read on the phone. Please connect and try again, or write it.":
    "ইন্টারনেট নেই, আর এই ছবি ফোনে পড়া যায়নি। ইন্টারনেট চালু করে আবার চেষ্টা করুন, অথবা লিখে দিন।",
  "The writing is too small or unclear in this photo. Please take the photo closer, straight, in good light — or write it.":
    "এই ছবিতে লেখা খুব ছোট বা অস্পষ্ট। কাছে থেকে, সোজা করে, ভালো আলোতে ছবি তুলুন — অথবা লিখে দিন।",
  "The photo was a little unclear, so please check the items and prices carefully. A closer, straight photo in good light reads better.":
    "ছবিটি একটু অস্পষ্ট ছিল, তাই জিনিস ও দাম ভালো করে দেখে নিন। কাছে থেকে, সোজা করে, ভালো আলোতে ছবি তুললে আরও ভালো পড়া যায়।",
  "This does not look like a shopping receipt or list. Please take a photo of a receipt, or write it.":
    "এটা কেনাকাটার রসিদ/তালিকা মনে হচ্ছে না। রসিদের ছবি তুলুন, অথবা লিখে দিন।",
  "Could not read the receipt. First time needs internet. Please try again or write it.":
    "রসিদ পড়া যায়নি। প্রথমবার ইন্টারনেট লাগবে। আবার চেষ্টা করুন অথবা লিখে দিন।",
  "Downloading receipt reader…": "রসিদ পড়ার জিনিস ডাউনলোড হচ্ছে…",
  "Making the photo smaller…": "ছবিটি ছোট করা হচ্ছে…",
  "Opening the photo…": "ছবিটি খোলা হচ্ছে…",
  "Converting the photo to JPG…": "ছবিটি JPG-তে বদলানো হচ্ছে…",
  "HEIC photo. One moment — reading starts right after.":
    "HEIC ছবি। একটু অপেক্ষা করুন — তারপরই পড়া শুরু হবে।",
  "No internet. Receipt reading needs internet the first time. Please connect and try again, or write it.":
    "ইন্টারনেট নেই। প্রথমবার রসিদ পড়তে ইন্টারনেট লাগবে। ইন্টারনেট চালু করে আবার চেষ্টা করুন, অথবা লিখে দিন।",
  "Receipt reading took too long. Check your internet and try again, or write it.":
    "রসিদ পড়তে অনেক সময় লাগছে। ইন্টারনেট দেখে আবার চেষ্টা করুন, অথবা লিখে দিন।",
  "Could not download receipt reading. Check your internet and try again, or write it.":
    "রসিদ পড়ার জিনিস ডাউনলোড হয়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন, অথবা লিখে দিন।",
  "Fix or remove any wrong item. Same split, date and payer for all.":
    "ভুল জিনিস ঠিক করুন বা বাদ দিন। সবার জন্য একই ভাগ, তারিখ ও টাকা দেওয়া মানুষ।",
  "Item name": "জিনিসের নাম",
  "Receipt total is {amount}. Please check the list.":
    "রসিদের মোট {amount}। তালিকাটি দেখে নিন।",
  "Tap a suggestion or write your own.": "সাজেশনে ট্যাপ করুন অথবা নিজে লিখুন।",
  "What did you buy?": "কী কিনেছেন?",
  "Rice, Chicken, Oil": "চাল, মুরগি, তেল",
  "Price": "দাম",
  "Most bought in your flat": "আপনার ফ্ল্যাটে সবচেয়ে বেশি কেনা",
  "Common items": "সাধারণ জিনিস",
  "Bought {count} time": "{count} বার কেনা",
  "Bought {count} times": "{count} বার কেনা",
  "Each person pays {amount} · split between {count} person":
    "প্রত্যেকে দেবে {amount} · {count} জনের মধ্যে ভাগ",
  "Each person pays {amount} · split between {count} people":
    "প্রত্যেকে দেবে {amount} · {count} জনের মধ্যে ভাগ",
  "Most bought first. Write the price yourself.":
    "সবচেয়ে বেশি কেনা আগে। দাম নিজে লিখুন।",
  "Common items — tap one or write your own, then write the price.":
    "সাধারণ জিনিস — একটিতে ট্যাপ করুন অথবা নিজে লিখুন, তারপর দাম লিখুন।",
  "Who paid?": "কে টাকা দিয়েছে?",
  "{name} (you)": "{name} (আপনি)",
  "Paid by you": "আপনি টাকা দিয়েছেন",
  "Date": "তারিখ",
  "Quick date": "দ্রুত তারিখ",
  "Today": "আজ",
  "Yesterday": "গতকাল",
  "Saved.": "সংরক্ষিত।",
  "{product} {amount} added for everyone.": "{product} {amount} সবার জন্য যোগ হয়েছে।",
  "Each pays {amount} · {count} person": "প্রত্যেকে দেবে {amount} · {count} জন",
  "Each pays {amount} · {count} people": "প্রত্যেকে দেবে {amount} · {count} জন",
  "Almost ready": "প্রায় তৈরি",
  "Write item and price.": "জিনিস ও দাম লিখুন।",
  "Saved": "সংরক্ষিত",
  "Saving…": "সংরক্ষণ হচ্ছে…",
  "Save purchase": "কেনাকাটা সংরক্ষণ",
  "How much did it cost?": "কত টাকা লেগেছে?",
  "Write the total price": "মোট দাম লিখুন",
  "Split between who?": "কার কার মধ্যে ভাগ হবে?",
  "All flatmates, or choose some people": "সব ফ্ল্যাটমেট, অথবা কিছু মানুষ বেছে নিন",
  "Add this purchase": "এই কেনাকাটা যোগ করুন",

  // Purchases
  "Recent first. Search or filter by who paid.":
    "সাম্প্রতিক আগে। খুঁজুন অথবা কে টাকা দিয়েছে তা দিয়ে ফিল্টার করুন।",
  "Total spent": "মোট খরচ",
  "{count} purchases": "{count}টি কেনাকাটা",
  "You paid": "আপনি দিয়েছেন",
  "All time": "সব সময়",
  "Search purchases": "কেনাকাটা খুঁজুন",
  "Search item or person…": "জিনিস বা ব্যক্তি খুঁজুন…",
  "Clear search": "খোঁজা মুছুন",
  "No purchase found": "কোনো কেনাকাটা পাওয়া যায়নি",
  "Try another item or person name.": "অন্য জিনিস বা ব্যক্তির নাম দিয়ে চেষ্টা করুন।",
  "Each {amount}": "প্রত্যেকে {amount}",
  " · Split: {names}": " · ভাগ: {names}",
  " · {count} people": " · {count} জন",
  "Show {next} more purchases ({count} left)": "আরও {next}টি কেনাকাটা দেখান ({count}টি বাকি)",
  "Everything the flat bought. Total:": "ফ্ল্যাট যা যা কিনেছে। মোট:",
  "Nothing bought yet": "এখনো কিছু কেনা হয়নি",
  "Add your first purchase from the Add purchase section.":
    "কেনাকাটা যোগ বিভাগ থেকে প্রথম কেনাকাটা যোগ করুন।",
  "Paid by {name} · {date} · Each person pays {amount}":
    "{name} টাকা দিয়েছেন · {date} · প্রত্যেকে দেবে {amount}",
  " · Split between {names}": " · ভাগ: {names}",
  "Change": "বদলান",
  "Delete {product}?": "{product} মুছবেন?",
  "Price {amount}. This purchase will be removed for everyone.":
    "দাম {amount}। এই কেনাকাটা সবার জন্য মুছে যাবে।",
  "What was bought?": "কী কেনা হয়েছিল?",
  "Price (৳)": "দাম (৳)",
  "Each person pays": "প্রত্যেকে দেবে",
  "· split between {count} people": "· {count} জনের মধ্যে ভাগ",

  // Due money
  "A due clears only when the other person says: “I got the money.”":
    "অন্যজন “আমি টাকা পেয়েছি” বললেই বাকি মিটবে।",
  "You pay": "আপনি দেবেন",
  "You get": "আপনি পাবেন",
  "{count} to confirm": "{count}টি নিশ্চিত করতে হবে",
  "To confirm": "নিশ্চিত করতে হবে",
  "Nothing waiting": "কিছু অপেক্ষায় নেই",
  "Tap Pay on your due. The receiver is filled in for you.":
    "আপনার বাকিতে “দিন” ট্যাপ করুন। যিনি পাবেন তার নাম নিজে থেকে বসবে।",
  "Record a payment": "পেমেন্ট লিখুন",
  "Paid part of your due? Change only the amount. Paid more? The extra stays as advance.":
    "বাকির কিছু অংশ দিয়েছেন? শুধু পরিমাণ বদলান। বেশি দিয়েছেন? অতিরিক্তটা অগ্রিম থাকবে।",
  "Still to pay": "আরও দিতে হবে",
  "This is {amount} more than the due. After {name} confirms, the extra will stay as advance — your next due to {name} will be less by this amount.":
    "এটি বাকির চেয়ে {amount} বেশি। {name} নিশ্চিত করলে অতিরিক্তটা অগ্রিম থাকবে — {name}-এর কাছে আপনার পরের বাকি এই পরিমাণ কম হবে।",
  "Your due and {amount} extra advance are waiting for {name} to confirm.":
    "আপনার বাকি আর {amount} অতিরিক্ত অগ্রিম {name}-এর নিশ্চিত করার অপেক্ষায় আছে।",
  "{from}'s due and {amount} extra advance are waiting for {to} to confirm.":
    "{from}-এর বাকি আর {amount} অতিরিক্ত অগ্রিম {to}-এর নিশ্চিত করার অপেক্ষায় আছে।",
  "{amount} extra advance": "{amount} অতিরিক্ত অগ্রিম",
  "You have no due. Nothing to pay.": "আপনার বাকি নেই। কিছু দিতে হবে না।",
  "{name} has no due.": "{name}-এর বাকি নেই।",
  "Paid to": "যাকে দিলেন",
  "Choose a person": "একজনকে বেছে নিন",
  "{name} — due {amount}": "{name} — বাকি {amount}",
  ", can pay now {amount}": ", এখন দিতে পারবেন {amount}",
  "Your due to {name}": "{name}-এর কাছে আপনার বাকি",
  "{from}'s due to {to}": "{to}-এর কাছে {from}-এর বাকি",
  "Waiting for {name} to confirm": "{name}-এর নিশ্চিত করার অপেক্ষায়",
  "You can pay now": "এখন দিতে পারবেন",
  "{name} can pay now": "{name} এখন দিতে পারবে",
  "All your due is waiting for {name} to confirm.":
    "আপনার সব বাকি {name}-এর নিশ্চিত করার অপেক্ষায় আছে।",
  "All of {from}'s due is waiting for {to} to confirm.":
    "{from}-এর সব বাকি {to}-এর নিশ্চিত করার অপেক্ষায় আছে।",
  "Amount (৳)": "পরিমাণ (৳)",
  "You can pay now {amount} only.": "এখন শুধু {amount} দিতে পারবেন।",
  "{name} can pay now {amount} only.": "{name} এখন শুধু {amount} দিতে পারবে।",
  " {amount} is already waiting for {name} to confirm.":
    " {amount} ইতিমধ্যে {name}-এর নিশ্চিত করার অপেক্ষায় আছে।",
  "After this, you can still pay {amount}.": "এরপরও আপনি {amount} দিতে পারবেন।",
  "After this, {name} can still pay {amount}.": "এরপরও {name} {amount} দিতে পারবে।",
  "Can pay now": "এখন দেওয়া যাবে",
  "After this, {amount} will stay due.": "এরপর {amount} বাকি থাকবে।",
  "How did you pay?": "কীভাবে টাকা দিলেন?",
  "Cash": "ক্যাশ",
  "bKash": "bKash",
  "Nagad": "Nagad",
  "{name}'s {app} number": "{name}-এর {app} নম্বর",
  "Amount to write": "যে পরিমাণ লিখবেন",
  "Use Send Money only. Not Payment, not Cash Out.":
    "শুধু Send Money ব্যবহার করুন। Payment নয়, Cash Out নয়।",
  "Tap the button below. The number will copy and {app} will open.":
    "নিচের বাটনে ট্যাপ করুন। নম্বর কপি হবে আর {app} খুলবে।",
  "Tap Send Money only, then paste the number.":
    "শুধু Send Money-তে ট্যাপ করুন, তারপর নম্বরটি পেস্ট করুন।",
  "Write the amount {amount} and your PIN.":
    "পরিমাণ {amount} আর আপনার PIN লিখুন।",
  "Come back here and tap “I paid”. {name} will confirm.":
    "এখানে ফিরে এসে “আমি দিয়েছি”-তে ট্যাপ করুন। {name} নিশ্চিত করবেন।",
  "Copy the number and open {app}.": "নম্বর কপি করে {app} খুলুন।",
  "Tap Send Money and paste the number.": "Send Money-তে ট্যাপ করে নম্বর পেস্ট করুন।",
  "Write {amount} and your PIN.": "{amount} আর আপনার PIN লিখুন।",
  "Come back and tap “I paid”.": "ফিরে এসে “আমি দিয়েছি” ট্যাপ করুন।",
  "Copy number & open {app}": "নম্বর কপি করে {app} খুলুন",
  "Copy amount": "পরিমাণ কপি করুন",
  "Copy & open {app}": "কপি করে {app} খুলুন",
  "Amount": "পরিমাণ",
  "{app} number copied: {number}": "{app} নম্বর কপি হয়েছে: {number}",
  "Amount copied: {amount}": "পরিমাণ কপি হয়েছে: {amount}",
  "Long-press the number to copy it.": "নম্বরটি লং-প্রেস করে কপি করুন।",
  "{name} has not saved a {app} number yet. Ask {name} to add it in More → Your account. You can still pay cash, then tap “I paid”.":
    "{name} এখনো {app} নম্বর সংরক্ষণ করেননি। {name}-কে আরও → আপনার অ্যাকাউন্টে নম্বর যোগ করতে বলুন। আপনি ক্যাশে টাকা দিয়ে “আমি দিয়েছি”-তে ট্যাপ করতে পারবেন।",
  "Your bKash / Nagad numbers": "আপনার bKash / Nagad নম্বর",
  "Flatmates see your number when they pay you. Nobody else can see it.":
    "ফ্ল্যাটমেটরা আপনাকে টাকা দেওয়ার সময় নম্বরটি দেখবে। আর কেউ দেখতে পারবে না।",
  "bKash number (if you want)": "bKash নম্বর (চাইলে)",
  "Nagad number (if you want)": "Nagad নম্বর (চাইলে)",
  "Save numbers": "নম্বর সংরক্ষণ করুন",
  "bKash number": "bKash নম্বর",
  "Nagad number": "Nagad নম্বর",
  "(if you want)": "(চাইলে)",
  "Save bKash / Nagad numbers": "bKash / Nagad নম্বর সংরক্ষণ করুন",
  "Change the password you use to log in": "লগ ইন করার পাসওয়ার্ড বদলান",
  "Not saved yet": "এখনো সংরক্ষণ করা হয়নি",
  "Edit numbers": "নম্বর বদলান",
  "Add bKash / Nagad numbers": "bKash / Nagad নম্বর যোগ করুন",
  "Write your login password": "আপনার লগইন পাসওয়ার্ড লিখুন",
  "For safety, write your login password. Then you can add or change your bKash / Nagad numbers.":
    "নিরাপত্তার জন্য আপনার লগইন পাসওয়ার্ড লিখুন। তারপর bKash / Nagad নম্বর যোগ বা বদল করতে পারবেন।",
  "Comment": "মন্তব্য",
  "Comment (optional)": "মন্তব্য (চাইলে)",
  "How / when did you pay? Example: bKash at night, TrxID 9HX7…":
    "কীভাবে / কখন টাকা দিলেন? উদাহরণ: রাতে bKash, TrxID 9HX7…",
  "Write how or when you paid, or TrxID": "কীভাবে বা কখন টাকা দিলেন, বা TrxID লিখুন",
  "{name} will confirm after you tap “I paid”.":
    "“আমি দিয়েছি” ট্যাপ করার পর {name} নিশ্চিত করবেন।",
  "I paid": "আমি দিয়েছি",
  "I paid {name}": "আমি {name}-কে দিয়েছি",
  "Payments": "পেমেন্ট",
  "Waiting payments come first. A finished payment can be deleted only by a manager.":
    "অপেক্ষায় থাকা পেমেন্ট আগে। শেষ হওয়া পেমেন্ট শুধু ম্যানেজার মুছতে পারবেন।",
  "No payment yet": "এখনো পেমেন্ট নেই",
  "When someone pays a due, it will show here.":
    "কেউ বাকি টাকা দিলে এখানে দেখাবে।",
  "Waiting for confirmation": "নিশ্চিত করার অপেক্ষায়",
  "{count} for you": "আপনার জন্য {count}টি",
  "Finished payments": "শেষ হওয়া পেমেন্ট",
  "{from} paid {to}": "{from} {to}-কে দিয়েছেন",
  "✓ Got the money": "✓ টাকা পেয়েছেন",
  "Got the money": "টাকা পেয়েছেন",
  "Waiting for {name}": "{name}-এর অপেক্ষায়",
  "Did not get the money": "টাকা পাননি",
  "Delete this payment?": "এই পেমেন্ট মুছবেন?",
  "This payment record will be removed.": "এই পেমেন্টের রেকর্ড মুছে যাবে।",
  "Delete this finished payment?": "শেষ হওয়া এই পেমেন্ট মুছবেন?",
  "If you delete this, the due will come back.":
    "এটি মুছলে বাকি আবার ফিরে আসবে।",
  "Show less": "কম দেখান",
  "Show all payments ({count})": "সব পেমেন্ট দেখান ({count})",

  // Monthly
  "No monthly reset. Totals keep going. Tap a day to see that day's purchases.":
    "মাসে হিসাব শূন্য হয় না। মোট চলতেই থাকে। সেই দিনের কেনাকাটা দেখতে দিনে ট্যাপ করুন।",
  "Month before": "আগের মাস",
  "Next month": "পরের মাস",
  "This month": "এই মাস",
  "Spent this month": "এই মাসে খরচ",
  "Each person share": "প্রত্যেকের ভাগ",
  "Total spent all time:": "সব সময়ের মোট খরচ:",
  "Flat total spent (all time)": "ফ্ল্যাটের মোট খরচ (সব সময়)",
  "Your total spent {amount}. Only purchases you are part of.": "আপনার মোট খরচ {amount}। শুধু যেসব কেনাকাটায় আপনি আছেন।",
  "Your total spent": "আপনার মোট খরচ",
  "{count} purchases · Flat {amount}": "{count}টি কেনাকাটা · ফ্ল্যাট {amount}",
  "Your share this month": "এই মাসে আপনার ভাগ",
  "Your share {amount} · Flat {flat}": "আপনার ভাগ {amount} · ফ্ল্যাট {flat}",
  "Your share {amount}": "আপনার ভাগ {amount}",
  "You are not in this split": "আপনি এই ভাগে নেই",
  "Your total this month": "এই মাসে আপনার মোট খরচ",
  "Flat total this month": "এই মাসে ফ্ল্যাটের মোট",
  "Your purchases": "আপনার কেনাকাটা",
  "Your total spent all time:": "আপনার সব সময়ের মোট খরচ:",
  "· Flat total {amount}": "· ফ্ল্যাটের মোট {amount}",
  ", your share {amount}, flat total {flat}": ", আপনার ভাগ {amount}, ফ্ল্যাটের মোট {flat}",
  "Each flatmate's total expense (own share) and money paid this month.": "এই মাসে প্রতিটি ফ্ল্যাটমেটের মোট খরচ (নিজের ভাগ) ও দেওয়া টাকা।",
  "Total expense": "মোট খরচ",
  "{name} total expense {percent}% of this month": "{name}-এর মোট খরচ এই মাসের {percent}%",
  "Flat total for each item this month.": "এই মাসে প্রতিটি জিনিসে ফ্ল্যাটের মোট।",
  "{day} {month}, spent {amount}": "{day} {month}, খরচ {amount}",
  "Nothing bought this day.": "এই দিনে কিছু কেনা হয়নি।",
  "Paid by {name}": "{name} টাকা দিয়েছেন",
  "This month, person by person": "এই মাস, প্রত্যেকে",
  "How much each flatmate paid this month.":
    "এই মাসে প্রতিটি ফ্ল্যাটমেট কত টাকা দিয়েছেন।",
  "Paid this month": "এই মাসে দিয়েছেন",
  "{name} paid {percent}% of this month": "{name} এই মাসের {percent}% দিয়েছেন",
  "Top items this month": "এই মাসের প্রধান জিনিস",
  "Where the money went most.": "টাকা সবচেয়ে বেশি কোথায় গেছে।",
  "No purchase this month yet.": "এই মাসে এখনো কেনাকাটা নেই।",
  "Download PDF report": "PDF রিপোর্ট ডাউনলোড",
  "Choose “Save as PDF”": "“Save as PDF” বেছে নিন",
  "Monthly report": "মাসিক রিপোর্ট",
  "Paid": "দিয়েছেন",
  "Balance this month": "এই মাসের ব্যালেন্স",
  "Balance now": "এখনকার ব্যালেন্স",
  "Item": "জিনিস",
  "Paid by": "টাকা দিয়েছেন",
  "Split": "ভাগ",
  "Made with Flat Manager. Amounts are whole taka.":
    "Flat Manager দিয়ে তৈরি। সব টাকা পুরো টাকায়।",
  "{count} time": "{count} বার",
  "{count} times": "{count} বার",

  // History
  "Who did what, and when.": "কে কী করেছে, কখন করেছে।",
  "All changes": "সব বদল",
  "Last 2 months": "শেষ ২ মাস",
  "Added, changed": "যোগ ও বদল",
  "Paid, confirmed": "দেওয়া ও নিশ্চিত",
  "Search history": "ইতিহাস খুঁজুন",
  "Search person, item or amount…": "ব্যক্তি, জিনিস বা পরিমাণ খুঁজুন…",
  "History filter": "ইতিহাস ফিল্টার",
  "All": "সব",
  "Nothing yet": "এখনো কিছু নেই",
  "Every change will show here, openly for all flatmates.":
    "প্রতিটি বদল এখানে দেখাবে, সব ফ্ল্যাটমেটের জন্য খোলাখুলি।",
  "No history found": "কোনো ইতিহাস পাওয়া যায়নি",
  "Try another person, item or amount.":
    "অন্য ব্যক্তি, জিনিস বা পরিমাণ দিয়ে চেষ্টা করুন।",
  "Show all history": "সব ইতিহাস দেখান",
  "{count} change": "{count}টি বদল",
  "{count} changes": "{count}টি বদল",
  "Show more history ({count})": "আরও ইতিহাস দেখান ({count})",
  "History older than 2 months is removed automatically.":
    "২ মাসের পুরনো ইতিহাস নিজে থেকে মুছে যায়।",
  // History rows (known sentences, translated; names/items stay as written)
  "{name} added {product}": "{name} {product} যোগ করেছেন",
  "Each person pays {amount}": "প্রত্যেকে দেবে {amount}",
  "Split: {names}": "ভাগ: {names}",
  "{count} people": "{count} জন",
  "{name} changed a purchase": "{name} একটি কেনাকাটা বদলেছেন",
  "No change.": "কোনো বদল নেই।",
  "Name": "নাম",
  "{name} deleted {product}": "{name} {product} মুছেছেন",
  "{name} confirmed the money": "{name} টাকা পাওয়ার কথা নিশ্চিত করেছেন",
  "From {name}": "{name}-এর কাছ থেকে",
  "Finished": "শেষ হয়েছে",
  "{name} did not get the money": "{name} টাকা পাননি",
  "{name} deleted a payment": "{name} একটি পেমেন্ট মুছেছেন",
  "Was finished, so the due came back": "শেষ হয়েছিল, তাই বাকি ফিরে এসেছে",
  "{name} changed the flat name": "{name} ফ্ল্যাটের নাম বদলেছেন",
  "{name} joined the flat": "{name} ফ্ল্যাটে যোগ দিয়েছেন",
  "{name} created the flat": "{name} ফ্ল্যাট তৈরি করেছেন",
  "{name} made {other} a manager": "{name} {other}-কে ম্যানেজার করেছেন",
  "{name} removed {other}'s manager role": "{name} {other}-এর ম্যানেজার ভূমিকা সরিয়েছেন",
  "{name} is a normal member now": "{name} এখন সাধারণ সদস্য",
  "{name} made a one-time code for {other}": "{name} {other}-এর জন্য একবারের কোড তৈরি করেছেন",
  "{name} logged in with a one-time code": "{name} একবারের কোড দিয়ে লগ ইন করেছেন",
  "{name} set a new password": "{name} নতুন পাসওয়ার্ড দিয়েছেন",
  "{name} changed the password": "{name} পাসওয়ার্ড বদলেছেন",
  "{name} saved bKash / Nagad numbers": "{name} bKash / Nagad নম্বর সংরক্ষণ করেছেন",
  "{name} made a new flat invite code": "{name} নতুন ফ্ল্যাট ইনভাইট কোড তৈরি করেছেন",
  "{name} is the main manager": "{name} প্রধান ম্যানেজার",
  "{name} restored this flat from a backup": "{name} ব্যাকআপ থেকে এই ফ্ল্যাট ফিরিয়ে এনেছেন",
  "{name} removed {other} from the flat": "{name} {other}-কে ফ্ল্যাট থেকে সরিয়েছেন",
  "{name} left the flat": "{name} ফ্ল্যাট ছেড়ে দিয়েছেন",
  "Must set a new password": "নতুন পাসওয়ার্ড দিতে হবে",
  "Members and accounts stayed the same": "সদস্য ও অ্যাকাউন্ট একই আছে",
  "{name} restored a backup": "{name} একটি ব্যাকআপ ফিরিয়ে এনেছেন",

  // Members
  "Managers manage the flat. The main manager can never be removed.":
    "ম্যানেজাররা ফ্ল্যাট পরিচালনা করেন। প্রধান ম্যানেজারকে কখনো সরানো যাবে না।",
  "One code works for one flatmate only. After they join, a new code comes automatically.":
    "একটি কোড শুধু একজন ফ্ল্যাটমেটের জন্য কাজ করে। তিনি যোগ দিলে নতুন কোড নিজে থেকে আসবে।",
  "Flat invite link": "ফ্ল্যাটের ইনভাইট লিংক",
  "Send this link to one flatmate. Opening it joins this flat. It works one time only.":
    "এই লিংকটি একজন ফ্ল্যাটমেটকে পাঠান। লিংক খুললেই এই ফ্ল্যাটে যোগ দেবেন। এটি একবারই কাজ করবে।",
  "Copy invite link": "ইনভাইট লিংক কপি করুন",
  "Share": "শেয়ার করুন",
  "Invite link copied.": "ইনভাইট লিংক কপি হয়েছে।",
  "Long-press the link to copy it.": "কপি করতে লিংকে লং-প্রেস করুন।",
  "Join my flat on Flat Manager": "Flat Manager-এ আমার ফ্ল্যাটে যোগ দিন",
  "Join {name} on Flat Manager. Open this link to join:":
    "Flat Manager-এ {name}-এ যোগ দিন। যোগ দিতে এই লিংকটি খুলুন:",
  "You opened an invite link": "আপনি একটি ইনভাইট লিংক খুলেছেন",
  "Choose your name below, then create your account to join {name}.":
    "নিচে আপনার নাম বেছে নিন, তারপর অ্যাকাউন্ট তৈরি করে {name}-এ যোগ দিন।",
  "This invite link is for one flatmate. Create your account to join the flat.":
    "এই ইনভাইট লিংকটি একজন ফ্ল্যাটমেটের জন্য। ফ্ল্যাটে যোগ দিতে অ্যাকাউন্ট তৈরি করুন।",
  "Checking your invite link…": "আপনার ইনভাইট লিংক যাচাই হচ্ছে…",
  "Invite link": "ইনভাইট লিংক",
  "You were invited to join this flat. Choose your name, then tap Join this flat.":
    "আপনাকে এই ফ্ল্যাটে যোগ দিতে ডাকা হয়েছে। আপনার নাম বেছে নিন, তারপর “এই ফ্ল্যাটে যোগ দিন” চাপুন।",
  "Make a new invite code?": "নতুন ইনভাইট কোড তৈরি করবেন?",
  "The old code will not work. Give the new code to new flatmates.":
    "পুরনো কোড কাজ করবে না। নতুন ফ্ল্যাটমেটদের নতুন কোড দিন।",
  "Make new code": "নতুন কোড তৈরি করুন",
  "Write the flat name": "ফ্ল্যাটের নাম লিখুন",
  "Save name": "নাম সংরক্ষণ",
  "Tap the dots button to manage a flatmate.":
    "ফ্ল্যাটমেট পরিচালনা করতে ডট বাটনে ট্যাপ করুন।",
  "Normal members manage only their own entries.":
    "সাধারণ সদস্যরা শুধু নিজের এন্ট্রি পরিচালনা করেন।",
  "No account yet": "এখনো অ্যাকাউন্ট নেই",
  ", spent {amount}": ", খরচ {amount}",
  "Has due": "বাকি আছে",
  "Will get back": "ফেরত পাবেন",
  "All clear": "সব পরিষ্কার",
  "Manage {name}": "{name}-কে পরিচালনা করুন",
  "Close menu": "মেনু বন্ধ করুন",
  "Make {name} a manager?": "{name}-কে ম্যানেজার করবেন?",
  "{name} will become a manager. He can do everything a manager can do: manage members, see the invite code, fix any entry, and make or remove other managers.":
    "{name} ম্যানেজার হবেন। ম্যানেজার যা করতে পারেন তিনি সব পারবেন: সদস্য পরিচালনা, ইনভাইট কোড দেখা, যেকোনো এন্ট্রি ঠিক করা, অন্য ম্যানেজার করা বা সরানো।",
  "Make manager": "ম্যানেজার করুন",
  "Write your password to make {name} a manager":
    "{name}-কে ম্যানেজার করতে আপনার পাসওয়ার্ড লিখুন",
  "Remove {name}'s manager role?": "{name}-এর ম্যানেজার ভূমিকা সরাবেন?",
  "{name} will become a normal member. He can still use the app and manage his own entries.":
    "{name} সাধারণ সদস্য হবেন। তিনি অ্যাপ ব্যবহার ও নিজের এন্ট্রি পরিচালনা করতে পারবেন।",
  "Remove manager": "ম্যানেজার সরান",
  "Reset {name}'s password?": "{name}-এর পাসওয়ার্ড রিসেট করবেন?",
  "{name} will get a one-time code from you. He logs in with his email and the code, then sets a new password. The code works one time only, for 24 hours.":
    "{name} আপনার কাছ থেকে একবারের কোড পাবেন। তিনি ইমেইল ও কোড দিয়ে লগ ইন করে নতুন পাসওয়ার্ড দেবেন। কোডটি একবারই কাজ করবে, ২৪ ঘণ্টার জন্য।",
  "Make one-time code": "একবারের কোড তৈরি করুন",
  "Reset password": "পাসওয়ার্ড রিসেট",
  "Remove {name}?": "{name}-কে সরাবেন?",
  "All of {name}'s information and calculations will be deleted. His purchases and payments will be removed and everyone's due will be calculated again. This cannot be undone.":
    "{name}-এর সব তথ্য ও হিসাব মুছে যাবে। তার কেনাকাটা ও পেমেন্ট সরানো হবে এবং সবার বাকি আবার হিসাব হবে। এটি ফেরানো যাবে না।",
  "Remove": "সরান",
  "Remove flatmate": "ফ্ল্যাটমেট সরান",
  "Backup": "ব্যাকআপ",
  "All flat records in one file. Keep it safe, restore it here later.":
    "ফ্ল্যাটের সব রেকর্ড একটি ফাইলে। নিরাপদে রাখুন, পরে এখানে ফিরিয়ে আনুন।",
  "Downloading…": "ডাউনলোড হচ্ছে…",
  "Download backup": "ব্যাকআপ ডাউনলোড",
  "Excel file": "Excel ফাইল",
  "Restore": "ফিরিয়ে আনুন",
  "Invite code copied.": "ইনভাইট কোড কপি হয়েছে।",
  "Backup could not be downloaded. Please try again.":
    "ব্যাকআপ ডাউনলোড হয়নি। আবার চেষ্টা করুন।",
  "Excel file downloaded.": "Excel ফাইল ডাউনলোড হয়েছে।",
  "Backup downloaded. Keep it safe.": "ব্যাকআপ ডাউনলোড হয়েছে। নিরাপদে রাখুন।",
  "This backup file is too big. Please choose a correct Flat Manager backup file.":
    "এই ব্যাকআপ ফাইলটি অনেক বড়। সঠিক Flat Manager ব্যাকআপ ফাইল বেছে নিন।",
  "This file could not be read. Please choose the backup file again.":
    "এই ফাইলটি পড়া যায়নি। ব্যাকআপ ফাইলটি আবার বেছে নিন।",
  "Restore this backup?": "এই ব্যাকআপ ফিরিয়ে আনবেন?",
  "Backup of {flat}, downloaded on {date}. It has {purchases} purchases and {payments} payments. This will replace the purchases, payments and history in this flat. Members and accounts will stay.":
    "{flat}-এর ব্যাকআপ, {date}-এ ডাউনলোড করা। এতে {purchases}টি কেনাকাটা ও {payments}টি পেমেন্ট আছে। এটি এই ফ্ল্যাটের কেনাকাটা, পেমেন্ট ও ইতিহাস বদলে দেবে। সদস্য ও অ্যাকাউন্ট থাকবে।",
  "Restore backup": "ব্যাকআপ ফিরিয়ে আনুন",
  "Write your password to restore the backup":
    "ব্যাকআপ ফিরিয়ে আনতে আপনার পাসওয়ার্ড লিখুন",
  "Write your password to delete this purchase":
    "এই কেনাকাটা মুছতে আপনার পাসওয়ার্ড লিখুন",
  "Write your password to delete this payment":
    "এই পেমেন্ট মুছতে আপনার পাসওয়ার্ড লিখুন",
  "Write your password to remove {name}":
    "{name}-কে সরাতে আপনার পাসওয়ার্ড লিখুন",
  "Write your password to leave this flat":
    "এই ফ্ল্যাট ছাড়তে আপনার পাসওয়ার্ড লিখুন",
  "Your account": "আপনার অ্যাকাউন্ট",
  "Change password": "পাসওয়ার্ড বদলান",
  "Show password": "পাসওয়ার্ড দেখুন",
  "Hide password": "পাসওয়ার্ড লুকান",
  "At least 6 letters or numbers. Only you should know it.":
    "কমপক্ষে ৬টি অক্ষর বা সংখ্যা। শুধু আপনি জানবেন।",
  "Password you use to log in": "লগ ইন করার পাসওয়ার্ড",
  "The two new passwords are not the same. Please write again.":
    "দুটি নতুন পাসওয়ার্ড এক নয়। আবার লিখুন।",
  "Current password": "বর্তমান পাসওয়ার্ড",
  "Write your current password": "আপনার বর্তমান পাসওয়ার্ড লিখুন",

  // manager mode (managers see the simple member view by default)
  "Manager mode": "ম্যানেজার মোড",
  "Off — simple member view":
    "বন্ধ — সাধারণ সদস্যের মতো",
  "On — manager options are showing":
    "চালু — ম্যানেজারের অপশন দেখা যাচ্ছে",
  "Turn Manager mode on": "ম্যানেজার মোড চালু করুন",
  "Turn Manager mode off": "ম্যানেজার মোড বন্ধ করুন",
  "Manager mode is on. Manager options are showing.":
    "ম্যানেজার মোড চালু হয়েছে। ম্যানেজারের অপশন দেখা যাচ্ছে।",
  "Manager mode is off. Simple member view.":
    "ম্যানেজার মোড বন্ধ হয়েছে। সাধারণ সদস্যের মতো দেখা যাচ্ছে।",
  "Manager mode is off. Turn it on in More to manage flatmates.":
    "ম্যানেজার মোড বন্ধ আছে। ফ্ল্যাটমেট পরিচালনা করতে আরও থেকে চালু করুন।",

  // notifications (manual due reminder only)
  "Notifications": "নোটিফিকেশন",
  "Dark mode": "ডার্ক মোড",
  "Dark": "ডার্ক",
  "Light": "লাইট",
  "Dark — easy on the eyes at night": "ডার্ক — রাতে চোখের জন্য আরামদায়ক",
  "Light — bright and clear": "লাইট — উজ্জ্বল ও পরিষ্কার",
  "On — flatmates can remind you about due money":
    "চালু — বাকির মনে করানো পাবেন",
  "Off — turn on to get due reminders":
    "বন্ধ — বাকির মনে করানো পেতে চালু করুন",
  "Checking…": "দেখা হচ্ছে…",
  "Blocked — allow notifications for this app in your browser settings":
    "বন্ধ করা আছে — ব্রাউজারের সেটিংস থেকে এই অ্যাপের নোটিফিকেশন অনুমতি দিন",
  "Not ready yet. Please try again later.":
    "এখনো তৈরি নয়। পরে আবার চেষ্টা করুন।",
  "This browser cannot show notifications. Try Chrome.":
    "এই ব্রাউজারে নোটিফিকেশন দেখা যাবে না। Chrome ব্যবহার করুন।",
  "On iPhone, first add Flat Manager to your Home Screen, then turn this on.":
    "iPhone-এ প্রথমে Flat Manager হোম স্ক্রিনে যোগ করুন, তারপর এটি চালু করুন।",
  "Turn notifications on": "নোটিফিকেশন চালু করুন",
  "Turn notifications off": "নোটিফিকেশন বন্ধ করুন",
  "Notifications could not be turned on. Please try again.":
    "নোটিফিকেশন চালু করা যায়নি। আবার চেষ্টা করুন।",
  "Remind": "মনে করান",
  "Remind again": "আবার মনে করান",
  "You can remind {name} again in {time}": "{time} পরে আবার {name}-কে মনে করাতে পারবেন",
  "Remind {name} to confirm the payment": "{name}-কে পেমেন্ট নিশ্চিত করতে মনে করান",
  "You paid {to} {amount}": "আপনি {to}-কে {amount} দিয়েছেন",
  "Remind {name} about the due money":
    "{name}-কে বাকি টাকার কথা মনে করিয়ে দিন",

  // install prompt (PWA)
  "Install the Flat Manager app": "Flat Manager অ্যাপটি ইনস্টল করুন",
  "One tap from your Home Screen. Fast, and works without internet too.":
    "হোম স্ক্রিন থেকে এক ট্যাপেই খুলবে। দ্রুত, ইন্টারনেট ছাড়াও চলবে।",
  "Install app": "অ্যাপ ইনস্টল করুন",
  "Chrome is getting the install ready…": "Chrome ইনস্টল তৈরি করছে…",
  "Skip": "পরে করব",
  "Close install message": "ইনস্টলের বার্তা বন্ধ করুন",
  "Tap the Share button below": "নিচের Share বাটনে ট্যাপ করুন",
  "Tap “Add to Home Screen”": "“Add to Home Screen”-এ ট্যাপ করুন",
  "Tap “Add” — done!": "“Add”-এ ট্যাপ করুন — হয়ে গেল!",
  "Tap the ⋮ menu at the top right of Chrome":
    "Chrome-এর উপরে ডানদিকের ⋮ মেনুতে ট্যাপ করুন",
  "Tap “Install app” (or “Add to Home screen”)":
    "“Install app”-এ ট্যাপ করুন (অথবা “Add to Home screen”)",
  "Tap “Install” — done!": "“Install”-এ ট্যাপ করুন — হয়ে গেল!",
  "Okay": "ঠিক আছে",

  // notification Allow prompt (Home, after install modal)
  "Turn on": "চালু করুন",
  "A flatmate can remind you about due money, or to confirm a payment you got. Only these manual reminders will come.":
    "ফ্ল্যাটমেট বাকি টাকার কথা, অথবা পাওয়া পেমেন্ট নিশ্চিত করতে মনে করিয়ে দিতে পারবে। শুধু এই নিজে পাঠানো মনে করানোই যাবে।",

  // first-time guided tour
  "Guide tour": "গাইড ট্যুর",
  "Step {step} of {total}": "ধাপ {step} / {total}",
  "Skip tour": "গাইড বাদ দিন",
  "Next": "পরেরটা",
  "Version {version}": "ভার্সন {version}",
  "What's new": "নতুন যা এসেছে",
  "Pay more than the due — the extra stays as advance for next time.":
    "বাকির চেয়ে বেশি টাকা দেওয়া যাবে — অতিরিক্তটা পরের বারের জন্য অগ্রিম থাকবে।",
  "Write a comment when you pay, so the receiver knows how or when you paid.":
    "টাকা দেওয়ার সময় মন্তব্য লেখা যাবে, যাতে যিনি পাবেন তিনি বুঝতে পারেন কীভাবে বা কখন দিয়েছেন।",
  "History now follows your language — Bangla or English, old entries too.":
    "ইতিহাস এখন আপনার ভাষাতেই দেখাবে — বাংলা বা English, পুরনো লেখাগুলোও।",
  "Got it": "বুঝেছি",
  "Show the guide tour again": "গাইড ট্যুর আবার দেখুন",
  "Here you see who will pay whom. Tap Pay to pay your due money.":
    "এখানে দেখবেন কে কাকে টাকা দেবে। বাকি টাকা দিতে দিন-এ ট্যাপ করুন।",
  "Add a purchase": "কেনাকাটা যোগ করুন",
  "Tap the big Add button, write what you bought and the price. It splits between flatmates by itself.":
    "বড় যোগ বাটনে ট্যাপ করে কী কিনেছেন ও দাম লিখুন। ফ্ল্যাটমেটদের মধ্যে নিজে নিজেই ভাগ হয়ে যাবে।",
  "See all purchases": "সব কেনাকাটা দেখুন",
  "Every purchase is here, day by day. Search, or edit and delete your own entries.":
    "সব কেনাকাটা এখানে দিন অনুযায়ী আছে। খুঁজুন, বা নিজের এন্ট্রি বদলান ও মুছুন।",
  "Pay your due here. It is finished only when the receiver taps “I got the money”.":
    "এখান থেকে বাকি টাকা দিন। যিনি টাকা পাবেন তিনি “আমি টাকা পেয়েছি” ট্যাপ করলেই শেষ হবে।",
  "Your account, bKash / Nagad numbers, notifications and help are in More.":
    "আপনার অ্যাকাউন্ট, bKash / Nagad নম্বর, নোটিফিকেশন ও সাহায্য আরও-তে আছে।",

  // how to use + privacy & security (More)
  "How to use": "কিভাবে ব্যবহার করবেন",
  "Privacy & Security": "গোপনীয়তা ও নিরাপত্তা",
  "Easy steps for everyone": "সবার জন্য সহজ ধাপ",
  "How your information stays safe": "আপনার তথ্য কিভাবে নিরাপদ থাকে",
  "Back to More": "আরও-তে ফিরে যান",
  "Flat Manager keeps your flat money clear. Tap a topic to see the easy steps.":
    "Flat Manager আপনার ফ্ল্যাটের হিসাব পরিষ্কার রাখে। সহজ ধাপ দেখতে একটি বিষয়ে ট্যাপ করুন।",
  "Your flat money is private. Here is how Flat Manager keeps it safe, in easy words.":
    "আপনার ফ্ল্যাটের হিসাব গোপনীয়। Flat Manager কিভাবে এটি নিরাপদ রাখে, সহজ কথায় এখানে আছে।",
  "Join a flat or create your own": "ফ্ল্যাটে যোগ দিন বা নিজের ফ্ল্যাট তৈরি করুন",
  "To join, open the invite link your manager sent you, or write the invite code, and choose your name. The link and code work one time only. To start a new flat, create it and you become the main manager. One account can join many flats — switch flats from More. In More → Your flats, the dots button shows only on flats you are not in now — tap it to remove that flat. The flat you are in now has no dots button and cannot be removed, so switch to another flat first. The main manager can delete the whole flat from the same menu.":
    "যোগ দিতে ম্যানেজারের পাঠানো ইনভাইট লিংক খুলুন, বা ইনভাইট কোড লিখুন, তারপর আপনার নাম বেছে নিন। লিংক ও কোড একবারই কাজ করে। নতুন ফ্ল্যাট শুরু করতে ফ্ল্যাট তৈরি করুন, আপনি প্রধান ম্যানেজার হবেন। একটি অ্যাকাউন্ট অনেক ফ্ল্যাটে যোগ দিতে পারে — আরও থেকে ফ্ল্যাট বদলান। আরও → আপনার ফ্ল্যাটে ডট বাটন শুধু সেই ফ্ল্যাটগুলোতে দেখায় যেগুলোতে এখন নেই — ট্যাপ করে সেই ফ্ল্যাট সরাতে পারবেন। এখন যে ফ্ল্যাটে আছেন সেখানে ডট বাটন নেই এবং সেটি সরানো যাবে না, আগে অন্য ফ্ল্যাটে যান। প্রধান ম্যানেজার একই মেনু থেকে পুরো ফ্ল্যাট মুছে ফেলতে পারবেন।",
  "Add a purchase and split it": "কেনাকাটা যোগ করে ভাগ করুন",
  "Tap Add, write what you bought and the price. Split with all flatmates, or choose only some people. The price is split equally in whole taka, and everyone can see it. You can edit or delete your own entries.":
    "যোগ-এ ট্যাপ করে কী কিনেছেন ও দাম লিখুন। সব ফ্ল্যাটমেটের মধ্যে ভাগ করুন, বা শুধু কিছু মানুষ বেছে নিন। দাম পুরো টাকায় সমান ভাগ হয়, সবাই দেখতে পারে। নিজের এন্ট্রি বদলাতে বা মুছতে পারবেন।",
  "Add by voice": "বলে যোগ করুন",
  "On the Add page, tap “Say it to add” and say the item and price, like “Rice 500 taka” — Bangla and English both work, in either app language. You can say many items in one sentence, like “Rice 500, Oil 200, Eggs 150”: a list appears, remove any wrong item, then tap Add all. Voice only fills the list — nothing is added until you check and tap Add. On iPhone, tap the same button and speak: it records for a few seconds and writes it down for you.":
    "যোগ পেজে “বলে যোগ করুন” ট্যাপ করে জিনিস আর দাম বলুন, যেমন “চাল ৫০০ টাকা” — অ্যাপ বাংলা বা English যেকোনো ভাষায় থাকুক, বাংলা ও English দুটোই চলবে। এক বাক্যে অনেক জিনিসও বলতে পারবেন, যেমন “চাল ৫০০, তেল ২০০, ডিম ১৫০”: একটি তালিকা আসবে, ভুল জিনিস বাদ দিয়ে সব যোগ করুন ট্যাপ করুন। ভয়েস শুধু তালিকা বসায় — দেখে নিয়ে যোগ করুন না চাপলে কিছুই যোগ হয় না। iPhone-এ একই বাটন ট্যাপ করে বলুন: কয়েক সেকেন্ড রেকর্ড হয়ে আপনার কথা লিখে বসিয়ে দেবে।",
  "Add from a receipt photo": "রসিদের ছবি থেকে যোগ করুন",
  "On the Add page, tap “Receipt” and take a photo of the shop receipt or your handwritten list, or choose one from your gallery. Bangla and English both work. With internet, the photo is sent to an AI service that reads the items and prices; without internet, the app reads it on your phone. The photo is not saved. A list appears: fix or remove any wrong item, then tap Add all. Each person can read one receipt photo a day.":
    "যোগ পেজে “রসিদ” ট্যাপ করে দোকানের রসিদ বা আপনার হাতে লেখা তালিকার ছবি তুলুন, বা গ্যালারি থেকে একটি ছবি বেছে নিন। বাংলা ও English দুটোই চলবে। ইন্টারনেট থাকলে ছবিটি একটি AI সার্ভিসে পাঠানো হয়, সেটি জিনিস ও দাম পড়ে দেয়; ইন্টারনেট না থাকলে অ্যাপ আপনার ফোনেই পড়ে। ছবি সংরক্ষণ হয় না। একটি তালিকা আসবে: ভুল জিনিস ঠিক করুন বা বাদ দিন, তারপর সব যোগ করুন ট্যাপ করুন। প্রতিদিন প্রতিজন একটি রসিদের ছবি পড়তে পারবেন।",
  "Monthly PDF report": "মাসিক PDF রিপোর্ট",
  "Open Monthly, choose the month, and tap “Download PDF report”. Then choose “Save as PDF”. The report has the month total, each person's paid, share and balance, who will pay whom, and the full purchase list.":
    "মাসিক পেজ খুলে মাস বেছে নিয়ে “PDF রিপোর্ট ডাউনলোড” ট্যাপ করুন। তারপর “Save as PDF” বেছে নিন। রিপোর্টে মাসের মোট, প্রত্যেকের দেওয়া টাকা, ভাগ ও ব্যালেন্স, কে কাকে টাকা দেবে, আর পুরো কেনাকাটার তালিকা থাকবে।",
  "Pay due money and confirm": "বাকি টাকা দিন ও নিশ্চিত করুন",
  "Home and Due show who will pay whom. Due is counted directly between two people: if you owe someone and later they owe you a share, the two amounts cancel first. Tap Pay, write the amount, and tap “I paid”. You can also write a comment — how or when you paid, or the TrxID — and the receiver will see it when confirming. The money is finished only when the receiver taps “I got the money”. You can pay a part now and the rest later, or pay more than the due: after the receiver confirms, the extra stays as advance, so your next due to that person is less by that amount.":
    "হোম ও বাকি পেজে কে কাকে টাকা দেবে দেখা যায়। বাকি সরাসরি দুইজনের মধ্যে হিসাব হয়: আপনি কারো কাছে বাকি থাকলে আর পরে তিনি আপনার কাছে ভাগের টাকা বাকি হলে, আগে দুইটা কাটাকাটি হয়। দিন-এ ট্যাপ করে পরিমাণ লিখে “আমি দিয়েছি” ট্যাপ করুন। চাইলে মন্তব্যও লিখতে পারবেন — কীভাবে বা কখন টাকা দিলেন, বা TrxID — নিশ্চিত করার সময় যিনি টাকা পাবেন তিনি সেটা দেখবেন। যিনি টাকা পাবেন তিনি “আমি টাকা পেয়েছি” ট্যাপ করলেই শেষ হবে। এখন কিছু দিয়ে বাকিটা পরে দিতে পারবেন, আবার বাকির চেয়ে বেশিও দিতে পারবেন: যিনি টাকা পাবেন তিনি নিশ্চিত করলে অতিরিক্তটা অগ্রিম থাকবে, তাই তার কাছে আপনার পরের বাকি এই পরিমাণ কম হবে।",
  "Remind about due money": "বাকি টাকার কথা মনে করান",
  "If someone will pay you, tap Remind on that line. They get one notification on their phone. Paid already and waiting? Tap Remind on that waiting payment, and the receiver gets a notification to confirm. Turn notifications on in More → Your account so flatmates can remind you too.":
    "কেউ আপনাকে টাকা দেবে এমন হলে সেই লাইনে মনে করান ট্যাপ করুন। তার ফোনে একটি নোটিফিকেশন যাবে। টাকা দিয়ে অপেক্ষা করছেন? সেই অপেক্ষমাণ পেমেন্টে মনে করান ট্যাপ করুন, যিনি টাকা পেয়েছেন তিনি নিশ্চিত করার নোটিফিকেশন পাবেন। ফ্ল্যাটমেটরাও যেন আপনাকে মনে করাতে পারে, আরও → আপনার অ্যাকাউন্ট থেকে নোটিফিকেশন চালু করুন।",
  "Pay with bKash or Nagad": "bKash বা Nagad দিয়ে টাকা দিন",
  "Save your bKash / Nagad number in More → Your account. When you pay, tap “Copy number & open bKash/Nagad”, then use Send Money only — not Payment, not Cash Out. Come back and tap “I paid”.":
    "আরও → আপনার অ্যাকাউন্টে আপনার bKash / Nagad নম্বর সংরক্ষণ করুন। টাকা দেওয়ার সময় “নম্বর কপি করে bKash/Nagad খুলুন” ট্যাপ করুন, তারপর শুধু Send Money ব্যবহার করুন — Payment নয়, Cash Out নয়। ফিরে এসে “আমি দিয়েছি” ট্যাপ করুন।",
  "Managers normally see the simple member view. Turn Manager mode on in More → Your account to see the invite code, manage flatmates, and use backup. Turn it off again for normal daily use.":
    "ম্যানেজাররা সাধারণত সাধারণ সদস্যের মতোই দেখেন। ইনভাইট কোড দেখতে, ফ্ল্যাটমেট পরিচালনা করতে ও ব্যাকআপ ব্যবহার করতে আরও → আপনার অ্যাকাউন্ট থেকে ম্যানেজার মোড চালু করুন। প্রতিদিনের সাধারণ ব্যবহারের জন্য আবার বন্ধ করে দিন।",
  "Backup your flat": "আপনার ফ্ল্যাটের ব্যাকআপ রাখুন",
  "A manager with Manager mode on can download a backup from Members and keep the file safe. Later, Restore from backup brings the purchases, payments and history back.":
    "ম্যানেজার মোড চালু থাকলে ম্যানেজার সদস্য পেজ থেকে ব্যাকআপ ডাউনলোড করে ফাইলটি নিরাপদে রাখতে পারেন। পরে ব্যাকআপ থেকে ফিরিয়ে আনলে কেনাকাটা, পেমেন্ট ও ইতিহাস ফিরে আসবে।",
  "Your password is protected": "আপনার পাসওয়ার্ড সুরক্ষিত",
  "Your password is saved only in a protected (hashed) form. Nobody can see your real password — not flatmates, not the manager. If you forget it, a manager can give you a one-time code to set a new one.":
    "আপনার পাসওয়ার্ড শুধু সুরক্ষিত (হ্যাশ করা) আকারে সংরক্ষিত থাকে। কেউ আপনার আসল পাসওয়ার্ড দেখতে পারে না — ফ্ল্যাটমেটরাও না, ম্যানেজারও না। ভুলে গেলে ম্যানেজার একবারের কোড দিতে পারেন, তা দিয়ে নতুন পাসওয়ার্ড দিতে পারবেন।",
  "Every flat is separate": "প্রতিটি ফ্ল্যাট আলাদা",
  "Only the members of a flat can see that flat's purchases, dues and history. People in other flats cannot see your flat, and logged-out visitors see no flat information.":
    "শুধু একটি ফ্ল্যাটের সদস্যরাই সেই ফ্ল্যাটের কেনাকাটা, বাকি ও ইতিহাস দেখতে পারে। অন্য ফ্ল্যাটের মানুষ আপনার ফ্ল্যাট দেখতে পারে না, আর লগ আউট থাকা অবস্থায় কোনো ফ্ল্যাটের তথ্য দেখা যায় না।",
  "Invite link and code work one time": "ইনভাইট লিংক ও কোড একবারই কাজ করে",
  "Each invite link and code can be used by one person only. After someone joins, a new code and link are made automatically. Share them only with the flatmate who will join.":
    "প্রতিটি ইনভাইট লিংক ও কোড শুধু একজনই ব্যবহার করতে পারে। কেউ যোগ দেওয়ার পর নিজে থেকে নতুন কোড ও লিংক তৈরি হয়। শুধু যে ফ্ল্যাটমেট যোগ দেবে তাকেই দিন।",
  "bKash / Nagad numbers": "bKash / Nagad নম্বর",
  "In More, your saved number is shown hidden (017••••678); the full number appears only after your login password. Your flatmates see the full number only when they pay you. Nobody else can see it, and numbers are never put in a backup file.":
    "আরও-তে আপনার সংরক্ষিত নম্বর লুকানো দেখায় (০১৭••••৬৭৮); পুরো নম্বর শুধু আপনার লগইন পাসওয়ার্ড দেওয়ার পর দেখা যায়। ফ্ল্যাটমেটরা পুরো নম্বর শুধু তখনই দেখে, যখন তারা আপনাকে টাকা দেয়। আর কেউ দেখতে পারে না, আর নম্বর কখনো ব্যাকআপ ফাইলে রাখা হয় না।",
  "Only manual reminders": "শুধু নিজে পাঠানো মনে করানো",
  "There are two notifications, both manual only: the due-money reminder, and the payment-confirmation reminder when a payer taps Remind on a waiting payment. Nothing is sent automatically for purchases or payments. You can turn notifications off any time in More → Your account.":
    "দুই ধরনের নোটিফিকেশন আছে, দুটোই শুধু নিজে পাঠাতে হয়: বাকি টাকার মনে করানো, আর অপেক্ষমাণ পেমেন্টে টাকা দেওয়া ব্যক্তি মনে করান ট্যাপ করলে পেমেন্ট নিশ্চিত করার মনে করানো। কেনাকাটা বা পেমেন্টের জন্য নিজে থেকে কিছু পাঠানো হয় না। আরও → আপনার অ্যাকাউন্ট থেকে যেকোনো সময় নোটিফিকেশন বন্ধ করতে পারবেন।",
  "History is kept for 2 months": "ইতিহাস ২ মাস রাখা হয়",
  "History shows who did what in the last 2 months. Older history is removed automatically, a little at a time. Your purchases, payments and balances are not removed by this.":
    "ইতিহাসে শেষ ২ মাসে কে কী করেছে তা দেখা যায়। এর চেয়ে পুরনো ইতিহাস নিজে থেকে অল্প অল্প করে মুছে যায়। এতে আপনার কেনাকাটা, পেমেন্ট ও ব্যালেন্স মুছে যায় না।",
  "Backup files": "ব্যাকআপ ফাইল",
  "Receipt photos": "রসিদের ছবি",
  "When you add from a receipt photo and you have internet, the small photo is sent to an AI service to read the items and prices, then only the list comes back. The app does not save the photo. Without internet, the photo is read on your phone only.":
    "রসিদের ছবি থেকে যোগ করার সময় ইন্টারনেট থাকলে ছোট ছবিটি একটি AI সার্ভিসে পাঠানো হয় জিনিস ও দাম পড়ার জন্য, তারপর শুধু তালিকাটি ফিরে আসে। অ্যাপ ছবি সংরক্ষণ করে না। ইন্টারনেট না থাকলে ছবি শুধু আপনার ফোনেই পড়া হয়।",
  "Voice recordings": "ভয়েস রেকর্ডিং",
  "On Android, voice is heard by your browser. On iPhone, the app records a few seconds and sends only that short recording to a voice service to write it down. The app does not save the recording.":
    "Android-এ ভয়েস আপনার ব্রাউজারই শোনে। iPhone-এ অ্যাপ কয়েক সেকেন্ড রেকর্ড করে শুধু সেই ছোট রেকর্ডিংটি একটি ভয়েস সার্ভিসে পাঠায় লিখে নেওয়ার জন্য। অ্যাপ রেকর্ডিং সংরক্ষণ করে না।",
  "A backup file has the flat's purchases, payments and history, so keep it safe. It never has passwords, bKash / Nagad numbers, or the invite code.":
    "ব্যাকআপ ফাইলে ফ্ল্যাটের কেনাকাটা, পেমেন্ট ও ইতিহাস থাকে, তাই এটি নিরাপদে রাখুন। এতে কখনো পাসওয়ার্ড, bKash / Nagad নম্বর বা ইনভাইট কোড থাকে না।",
  "Still confused? Ask your flat manager — they can show you in one minute.":
    "এখনো বুঝতে সমস্যা হলে ফ্ল্যাটের ম্যানেজারকে জিজ্ঞেস করুন — তিনি এক মিনিটে দেখিয়ে দিতে পারবেন।",
  "Keep your password and invite code to yourself, and your flat stays safe.":
    "পাসওয়ার্ড ও ইনভাইট কোড নিজের কাছেই রাখুন, আপনার ফ্ল্যাট নিরাপদ থাকবে।",
};

/* Server messages (easy English from lib/core.ts) shown as toasts.
   Exact matches first, then patterns with names. Unknown messages
   stay as they are — never hidden. */
const SERVER_EXACT: Record<string, string> = {
  "Code is correct. Choose your name.": "কোড সঠিক। আপনার নাম বেছে নিন।",
  "Backup file is correct.": "ব্যাকআপ ফাইল সঠিক।",
  "Backup restored. Purchases, payments and history are back.":
    "ব্যাকআপ ফিরে এসেছে। কেনাকাটা, পেমেন্ট ও ইতিহাস ফিরে এসেছে।",
  "Flat name saved.": "ফ্ল্যাটের নাম সংরক্ষিত।",
  "New invite code made.": "নতুন ইনভাইট কোড তৈরি হয়েছে।",
  "New password saved. Welcome back.": "নতুন পাসওয়ার্ড সংরক্ষিত। আবার স্বাগতম।",
  "Password changed.": "পাসওয়ার্ড বদলেছে।",
  "Payment deleted.": "পেমেন্ট মুছে গেছে।",
  "bKash / Nagad numbers saved.": "bKash / Nagad নম্বর সংরক্ষিত হয়েছে।",
  "Password correct. Now you can write your numbers.":
    "পাসওয়ার্ড সঠিক। এখন নম্বর লিখতে পারবেন।",
  "Wrong password. Write your own login password.":
    "ভুল পাসওয়ার্ড। আপনার নিজের লগইন পাসওয়ার্ড লিখুন।",
  "Please choose Cash, bKash or Nagad.": "ক্যাশ, bKash অথবা Nagad বেছে নিন।",
  "Purchase deleted.": "কেনাকাটা মুছে গেছে।",
  "Purchase saved.": "কেনাকাটা সংরক্ষিত।",
  "You are logged out.": "আপনি লগ আউট হয়েছেন।",
  "Thank you. This payment is finished.": "ধন্যবাদ। এই পেমেন্ট শেষ হয়েছে।",
  "Okay. The due is still there.": "ঠিক আছে। বাকি এখনো আছে।",
  "This code is not working. Ask manager for the new flat invite code.":
    "এই কোড কাজ করছে না। নতুন ফ্ল্যাট ইনভাইট কোডের জন্য ম্যানেজারকে জিজ্ঞেস করুন।",
  "This invite link is not working. It may be used already. Ask manager for a new invite link.":
    "এই ইনভাইট লিংক কাজ করছে না। এটি হয়তো আগেই ব্যবহার হয়ে গেছে। নতুন ইনভাইট লিংকের জন্য ম্যানেজারকে জিজ্ঞেস করুন।",
  "A finished payment cannot be deleted by flatmates. Only a manager can delete it if needed.":
    "শেষ হওয়া পেমেন্ট ফ্ল্যাটমেটরা মুছতে পারবে না। দরকার হলে শুধু ম্যানেজার মুছতে পারবেন।",
  "Admin secret code is not correct.": "অ্যাডমিন গোপন কোড সঠিক নয়।",
  "Choose at least one person for the split.": "ভাগের জন্য অন্তত একজনকে বেছে নিন।",
  "Email or password is not correct.": "ইমেইল অথবা পাসওয়ার্ড সঠিক নয়।",
  "For your own password, use Change password in Your account.":
    "নিজের পাসওয়ার্ডের জন্য আপনার অ্যাকাউন্টে পাসওয়ার্ড বদলান ব্যবহার করুন।",
  "Main manager is not ready yet. Please set the main manager email (ADMIN_EMAIL) on Vercel.":
    "প্রধান ম্যানেজার এখনো তৈরি নয়। Vercel-এ প্রধান ম্যানেজারের ইমেইল (ADMIN_EMAIL) দিন।",
  "New password must be at least 6 letters or numbers.":
    "নতুন পাসওয়ার্ড অন্তত ৬টি অক্ষর বা সংখ্যা হতে হবে।",
  "One chosen person was not found. Please choose again.":
    "বেছে নেওয়া একজনকে পাওয়া যায়নি। আবার বেছে নিন।",
  "Only a manager can do this.": "শুধু ম্যানেজার এটি করতে পারবেন।",
  "Only a manager can download the backup.": "শুধু ম্যানেজার ব্যাকআপ ডাউনলোড করতে পারবেন।",
  "Only a manager can give a password reset code.":
    "শুধু ম্যানেজার পাসওয়ার্ড রিসেট কোড দিতে পারবেন।",
  "Only a manager can make another flatmate a manager.":
    "শুধু ম্যানেজার অন্য ফ্ল্যাটমেটকে ম্যানেজার করতে পারবেন।",
  "Only a manager can remove a flatmate.": "শুধু ম্যানেজার ফ্ল্যাটমেট সরাতে পারবেন।",
  "Only a manager can restore a backup.": "শুধু ম্যানেজার ব্যাকআপ ফিরিয়ে আনতে পারবেন।",
  "Only the main manager can change the flat name.":
    "শুধু প্রধান ম্যানেজার ফ্ল্যাটের নাম বদলাতে পারবেন।",
  "Only the person who got the money can confirm it.":
    "যিনি টাকা পেয়েছেন শুধু তিনিই নিশ্চিত করতে পারবেন।",
  "Password must be at least 6 letters or numbers.":
    "পাসওয়ার্ড অন্তত ৬টি অক্ষর বা সংখ্যা হতে হবে।",
  "Please choose who paid.": "কে টাকা দিয়েছে বেছে নিন।",
  "Please choose who this purchase is split between.":
    "এই কেনাকাটা কাদের মধ্যে ভাগ হবে বেছে নিন।",
  "Please log in first.": "প্রথমে লগ ইন করুন।",
  "Please set a new password first.": "প্রথমে নতুন পাসওয়ার্ড দিন।",
  "Please write a correct email.": "সঠিক ইমেইল লিখুন।",
  "Please write a correct price.": "সঠিক দাম লিখুন।",
  "Please write a correct date.": "সঠিক তারিখ লিখুন।",
  "Too many tries. Please wait a few minutes, then try again.":
    "অনেকবার চেষ্টা হয়েছে। কয়েক মিনিট অপেক্ষা করে আবার চেষ্টা করুন।",
  "Please write the flat name.": "ফ্ল্যাটের নাম লিখুন।",
  "Please write what you bought.": "কী কিনেছেন লিখুন।",
  "Please write your flat name.": "আপনার ফ্ল্যাটের নাম লিখুন।",
  "Please write your name.": "আপনার নাম লিখুন।",
  "The two new passwords are not the same. Please write again.":
    "দুটি নতুন পাসওয়ার্ড এক নয়। আবার লিখুন।",
  "The two passwords are not the same. Please write again.":
    "দুটি পাসওয়ার্ড এক নয়। আবার লিখুন।",
  "This action was not found.": "এই কাজটি পাওয়া যায়নি।",
  "This backup file is too big. Please choose a correct Flat Manager backup file.":
    "এই ব্যাকআপ ফাইলটি অনেক বড়। সঠিক Flat Manager ব্যাকআপ ফাইল বেছে নিন।",
  "This code is finished. Ask your flat manager for a new code.":
    "এই কোড শেষ হয়ে গেছে। নতুন কোডের জন্য ফ্ল্যাট ম্যানেজারকে জিজ্ঞেস করুন।",
  "This email already has an account, but the password is not correct. Please write your account password.":
    "এই ইমেইলে আগে থেকে অ্যাকাউন্ট আছে, কিন্তু পাসওয়ার্ড সঠিক নয়। আপনার অ্যাকাউন্টের পাসওয়ার্ড লিখুন।",
  "This flatmate was not found.": "এই ফ্ল্যাটমেটকে পাওয়া যায়নি।",
  "This name is already in the flat. Choose your name from the list.":
    "এই নাম ফ্ল্যাটে আগে থেকেই আছে। তালিকা থেকে আপনার নাম বেছে নিন।",
  "This name is for the main manager of that flat.":
    "এই নাম ওই ফ্ল্যাটের প্রধান ম্যানেজারের জন্য।",
  "This name is for the main manager. Use the main manager email.":
    "এই নাম প্রধান ম্যানেজারের জন্য। প্রধান ম্যানেজারের ইমেইল ব্যবহার করুন।",
  "This name was not found.": "এই নাম পাওয়া যায়নি।",
  "This payment is already finished. It cannot be changed.":
    "এই পেমেন্ট ইতিমধ্যে শেষ। এটি বদলানো যাবে না।",
  "This payment was not found.": "এই পেমেন্ট পাওয়া যায়নি।",
  "This person already has an account. Please log in.":
    "এই ব্যক্তির আগে থেকে অ্যাকাউন্ট আছে। লগ ইন করুন।",
  "This purchase was not found.": "এই কেনাকাটা পাওয়া যায়নি।",
  "Use Change password in Your account.":
    "আপনার অ্যাকাউন্টে পাসওয়ার্ড বদলান ব্যবহার করুন।",
  "Wrong password. Write your own login password to make a manager.":
    "ভুল পাসওয়ার্ড। ম্যানেজার করতে আপনার নিজের লগইন পাসওয়ার্ড লিখুন।",
  "Wrong password. Write your own login password to restore the backup.":
    "ভুল পাসওয়ার্ড। ব্যাকআপ ফিরিয়ে আনতে আপনার নিজের লগইন পাসওয়ার্ড লিখুন।",
  "You are already in this flat. Use Switch flat to open it.":
    "আপনি ইতিমধ্যে এই ফ্ল্যাটে আছেন। খুলতে ফ্ল্যাট বদলান ব্যবহার করুন।",
  "You are not in that flat.": "আপনি ওই ফ্ল্যাটে নেই।",
  "You can change only your own entry.": "আপনি শুধু নিজের এন্ট্রি বদলাতে পারবেন।",
  "You can delete only your own entry.": "আপনি শুধু নিজের এন্ট্রি মুছতে পারবেন।",
  "You cannot confirm your own payment.": "আপনি নিজের পেমেন্ট নিশ্চিত করতে পারবেন না।",
  "You cannot pay yourself.": "আপনি নিজেকে টাকা দিতে পারবেন না।",
  "You cannot remove your own manager role. Ask another manager.":
    "আপনি নিজের ম্যানেজার ভূমিকা সরাতে পারবেন না। অন্য ম্যানেজারকে জিজ্ঞেস করুন।",
  "You cannot remove yourself.": "আপনি নিজেকে সরাতে পারবেন না।",
  "Your current password is not correct.": "আপনার বর্তমান পাসওয়ার্ড সঠিক নয়।",
  "Notifications are on. Flatmates can remind you about due money.":
    "নোটিফিকেশন চালু হয়েছে। ফ্ল্যাটমেটরা বাকি টাকার কথা মনে করিয়ে দিতে পারবে।",
  "Notifications are off on this device.":
    "এই ডিভাইসে নোটিফিকেশন বন্ধ হয়েছে।",
  "Notifications could not be turned on. Please try again.":
    "নোটিফিকেশন চালু করা যায়নি। আবার চেষ্টা করুন।",
  "Notifications are not ready yet. Please try again later.":
    "নোটিফিকেশন এখনো তৈরি নয়। পরে আবার চেষ্টা করুন।",
  "Reminder could not be sent. Please try again.":
    "মনে করানো পাঠানো যায়নি। আবার চেষ্টা করুন।",
  "Manager mode is off. Turn on Manager mode in More first.":
    "ম্যানেজার মোড বন্ধ আছে। প্রথমে আরও থেকে ম্যানেজার মোড চালু করুন।",
  "You are the main manager of this flat, so you cannot leave it. Delete this flat instead, or stay as main manager.":
    "আপনি এই ফ্ল্যাটের প্রধান ম্যানেজার, তাই ফ্ল্যাট ছেড়ে যেতে পারবেন না। এর বদলে ফ্ল্যাটটি মুছে ফেলুন, বা প্রধান ম্যানেজার হিসেবে থাকুন।",
  "Only the main manager can delete this flat. You can leave this flat instead.":
    "শুধু প্রধান ম্যানেজার এই ফ্ল্যাট মুছে ফেলতে পারবেন। এর বদলে আপনি ফ্ল্যাট ছেড়ে দিতে পারবেন।",
  "Wrong password. Write your own login password to delete this flat.":
    "ভুল পাসওয়ার্ড। এই ফ্ল্যাট মুছতে আপনার নিজের লগইন পাসওয়ার্ড লিখুন।",
  "Wrong password. Write your own login password to delete.":
    "ভুল পাসওয়ার্ড। মুছতে আপনার নিজের লগইন পাসওয়ার্ড লিখুন।",
  "You can remind only a flatmate who has due money to you.":
    "শুধু যার কাছে আপনার বাকি টাকা আছে, তাকেই মনে করাতে পারবেন।",
};

const SERVER_PATTERNS: [RegExp, string][] = [
  [/^(.+) added\.$/, "$1 যোগ হয়েছে।"],
  [/^(.+) is a normal member now\.$/, "$1 এখন সাধারণ সদস্য।"],
  [/^(.+) is now a manager\.$/, "$1 এখন ম্যানেজার।"],
  [/^(.+) removed from this flat\. All his information in this flat is deleted\. His account stays\.$/,
    "$1-কে এই ফ্ল্যাট থেকে সরানো হয়েছে। এই ফ্ল্যাটে তার সব তথ্য মুছে গেছে। তার অ্যাকাউন্ট আছে।"],
  [/^One-time code made for (.+)\.$/, "$1-এর একবারের কোড তৈরি হয়েছে।"],
  [/^Waiting for (.+) to confirm he got the money\.$/,
    "$1 টাকা পেয়েছেন নিশ্চিত করার অপেক্ষায়।"],
  [/^Welcome back, (.+)\.$/, "আবার স্বাগতম, $1।"],
  [/^Welcome, (.+)\. Your flat is restored\.$/, "স্বাগতম, $1। আপনার ফ্ল্যাট ফিরে এসেছে।"],
  [/^Welcome, (.+)\. Please set a new password\.$/,
    "স্বাগতম, $1। নতুন পাসওয়ার্ড দিন।"],
  [/^Welcome, (.+)\. You are now in (.+)\.$/, "স্বাগতম, $1। আপনি এখন $2-এ আছেন।"],
  [/^Welcome, (.+)\. Your flat is ready\.$/, "স্বাগতম, $1। আপনার ফ্ল্যাট তৈরি।"],
  [/^You are now in (.+)\.$/, "আপনি এখন $1-এ আছেন।"],
  [/^You left (.+)\. You are now in (.+)\.$/,
    "আপনি $1 ছেড়ে দিয়েছেন। আপনি এখন $2-এ আছেন।"],
  [/^You left (.+)\. Create a new flat or join a flat with an invite code\.$/,
    "আপনি $1 ছেড়ে দিয়েছেন। নতুন ফ্ল্যাট তৈরি করুন বা ইনভাইট কোড দিয়ে ফ্ল্যাটে যোগ দিন।"],
  [/^(.+) is deleted\. You are now in (.+)\.$/,
    "$1 মুছে গেছে। আপনি এখন $2-এ আছেন।"],
  [/^(.+) is deleted\. Create a new flat or join a flat with an invite code\.$/,
    "$1 মুছে গেছে। নতুন ফ্ল্যাট তৈরি করুন বা ইনভাইট কোড দিয়ে ফ্ল্যাটে যোগ দিন।"],
  [/^(.+) has no due to (.+)\.$/, "$2-এর কাছে $1-এর বাকি নেই।"],
  [/^(.+) has no account yet\.$/, "$1-এর এখনো অ্যাকাউন্ট নেই।"],
  [/^(.+) is already a manager\.$/, "$1 ইতিমধ্যে ম্যানেজার।"],
  [/^(.+) is not a manager\.$/, "$1 ম্যানেজার নয়।"],
  [/^(.+) is the main manager\. He cannot be removed\.$/,
    "$1 প্রধান ম্যানেজার। তাকে সরানো যাবে না।"],
  [/^(.+) is the main manager\. His main manager role cannot be removed\.$/,
    "$1 প্রধান ম্যানেজার। তার প্রধান ম্যানেজার ভূমিকা সরানো যাবে না।"],
  [/^(.+) is the main manager\. His password cannot be reset by a manager\.$/,
    "$1 প্রধান ম্যানেজার। ম্যানেজার তার পাসওয়ার্ড রিসেট করতে পারবেন না।"],
  [/^Waiting for (.+) to confirm he got the money\. (.+) extra will stay as advance\.$/,
    "$1-এর নিশ্চিত করার অপেক্ষায়। $2 অতিরিক্ত অগ্রিম থাকবে।"],
  [/^Your due and (.+) extra advance are waiting for (.+) to confirm\. Please wait for the confirmation\.$/,
    "আপনার বাকি আর $1 অতিরিক্ত অগ্রিম $2-এর নিশ্চিত করার অপেক্ষায় আছে। অনুগ্রহ করে নিশ্চিত করা পর্যন্ত অপেক্ষা করুন।"],
  [/^(.+)'s due and (.+) extra advance are waiting for (.+) to confirm\. Please wait for the confirmation\.$/,
    "$1-এর বাকি আর $2 অতিরিক্ত অগ্রিম $3-এর নিশ্চিত করার অপেক্ষায় আছে। অনুগ্রহ করে নিশ্চিত করা পর্যন্ত অপেক্ষা করুন।"],
  [/^Please write a correct (.+) number, like 01712345678\. Or leave it empty\.$/,
    "সঠিক $1 নম্বর লিখুন, যেমন 01712345678। অথবা খালি রাখুন।"],
  [/^This backup file is not correct\..*$/,
    "এই ব্যাকআপ ফাইল সঠিক নয়। সঠিক Flat Manager ব্যাকআপ ফাইল বেছে নিন।"],
  [/^Reminder sent to (.+)\.$/, "$1-কে মনে করিয়ে দেওয়া হয়েছে।"],
  [/^(.+) has no due to you\.$/, "আপনার কাছে $1-এর বাকি নেই।"],
  [/^(.+) has not turned on notifications yet\. Ask .+ to turn it on in More → Your account\.$/,
    "$1 এখনো নোটিফিকেশন চালু করেনি। তাকে আরও → আপনার অ্যাকাউন্ট থেকে চালু করতে বলুন।"],
  [/^Please wait\. You reminded (.+) a short time ago\. You can remind again in (\d+) minutes\.$/,
    "একটু অপেক্ষা করুন। আপনি কিছুক্ষণ আগে $1-কে মনে করিয়েছেন। $2 মিনিট পর আবার মনে করাতে পারবেন।"],
];

export function translateServerMessage(message: string, lang: Lang): string {
  if (lang !== "bn" || !message) return message;
  // Amounts and counts inside the message become Bangla digits too.
  if (SERVER_EXACT[message]) return toBanglaDigits(SERVER_EXACT[message]);
  for (const [re, bn] of SERVER_PATTERNS) {
    if (re.test(message)) return toBanglaDigits(message.replace(re, bn));
  }
  return toBanglaDigits(message);
}

export function translate(lang: Lang, en: string, vars?: Record<string, string | number>): string {
  // Digits written in the sentence itself (24 hours, 6 letters…)
  // become Bangla digits; {count}-style number values do too.
  // Text values (names, products) stay exactly as the user wrote them.
  let out = localizeDigits(lang, lang === "bn" ? (BN[en] ?? en) : en);
  if (vars) {
    for (const [k, v] of Object.entries(vars))
      out = out.split(`{${k}}`).join(
        typeof v === "number" ? localizeDigits(lang, v) : String(v));
  }
  return out;
}
