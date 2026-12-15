# TaskFlow desktop

## Run in development

```powershell
npm install
npm start
```

## Update the Windows app

```powershell
npm run update
```

Run this command from the project folder. It builds a Windows installer in a temporary folder and opens it so you can install the update; the temporary build files are removed afterward. Close TaskFlow first and choose the same installation folder to keep using your existing local tasks and tags.

To build and keep an installer in `package-win` without opening it, run `npm run dist`. The installed app adds a desktop shortcut and a Start menu entry. To enable or disable launching TaskFlow when signing in to Windows, open **Cài đặt** in the app. Auto-start is off by default.
