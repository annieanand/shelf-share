# Shelf Share

A cozy book-lending library for the Berkeley community. People add books from their own shelves (by barcode photo or title search), browse everyone's shelves, ask to borrow, and rate the books they own. Verified @berkeley.edu accounts can sign in, and any member can invite a friend's email.

## How it fits together

- **Website:** plain HTML, CSS and JavaScript in this repository. Netlify publishes it, and every change pushed here goes live by itself.
- **Sign-in and database:** Firebase (Google sign-in plus email links). `firestore.rules` is the server-side lock that keeps it to Berkeley accounts and invited emails.
- **Book covers and descriptions:** Open Library, with Google Books as a backup. Owners can also snap their own cover; it's shrunk in the browser and stored on the book, so it stays on Firebase's free plan.
- **Find a book:** free mood and theme matching ("cozy", "page-turner", "space") against genres, Open Library subject tags, owner reviews and descriptions. No AI, no cost.

## Files

- `index.html`, `style.css`, `app.js`: the site
- `config.js`: the Firebase project's web settings (not secret; the rules are what protect the data)
- `firestore.rules`: paste into Firebase > Firestore Database > Rules
- `netlify.toml`: tells Netlify there's no build step
