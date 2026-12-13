EKORA — FRESH BUILD
===================

ROOT FILE STRUCTURE
- index.html
- styles.css
- app.js
- firebase-config.js
- firestore.rules
- manifest.json
- sw.js
- assets/logo.svg
- assets/avatar.svg

IMPORTANT SETUP
1. Create a NEW GitHub repository, for example: ekora-v2.
2. Upload every file and folder from this ZIP to the repository ROOT. Do not upload the outer EKORA-NEW folder itself.
3. In GitHub: Settings > Pages > Deploy from a branch > main > /(root) > Save.
4. Keep Firebase Authentication > Sign-in method > Email/Password enabled.
5. Firebase Console > Firestore Database > Rules: paste firestore.rules and Publish.
6. Firebase Console > Authentication > Settings > Authorized domains:
   Add veer28x.github.io if it is not already listed. A GitHub Pages project URL uses this hostname.
7. Open the new Pages URL after deployment.

EXISTING SERVICES
- Firebase project retained: ekora-62dff.
- Cloudinary cloud name and unsigned preset are configured in app.js:
  cloud name: l0zkg5fe
  upload preset: ekora_upload

CLOUDINARY CHECK
In Cloudinary Console > Settings > Upload > Upload presets:
- Preset name must be exactly ekora_upload
- Signing Mode must be Unsigned
- The cloud name must be exactly l0zkg5fe
If the preset name differs, update CLOUDINARY_UPLOAD_PRESET in app.js to the exact preset name.
The Firebase API key in firebase-config.js is a browser client key, not an admin/service-account key.

COUPLE JOIN
- First person creates the shared space and shares the six-character invite code.
- Second person creates their own EKORA login, chooses Join with code, and enters the code.
- Both people must use the same published site URL and the same Firebase project.

NOTES
- Log out is inside Settings.
- Love notes support title, mood, pin, search, edit, and delete.
- Romantic Corner refreshes its featured quote every hour.
- Anniversary date is fixed at 27 May 2026; the next anniversary countdown updates automatically.
- Memories are shared through the couple Firestore space and update on both devices.
- Shared canvas strokes sync to both partners in real time; publish the included updated firestore.rules to enable the drawings collection.
- Bottom navigation is fixed at the bottom.
- Photo uploads are sent to Cloudinary, then the resulting image URL is saved in Firestore.

LIMITS / SECURITY
- These are client-side web app files; Firebase rules enforce signed-in couple membership for shared content.
- Invite codes are short and intended to be shared privately. Do not post them publicly.
- Anyone with access to your Cloudinary unsigned preset can upload to that Cloudinary preset; configure upload restrictions in Cloudinary if available.
