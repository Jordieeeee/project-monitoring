TWD SYSTEM - WINDOWS TEST PACKAGE
=================================

This runs the TWD document system on ONE Windows PC, for testing.
You open it in the browser at http://localhost:3000.
It is not the office server setup (no HTTPS, no backups, no automatic start).

This folder contains a copy of real accounts and records.
Delete everything when the test is finished (step 5).


1. INSTALL THREE PROGRAMS (once)
--------------------------------
Click Next through each installer and keep the default folders.

  a) Node.js 22 LTS ............ https://nodejs.org  (the "LTS" button, Windows Installer .msi)
  b) PostgreSQL 17 ............. https://www.postgresql.org/download/windows/
                                 (EDB installer). It asks for a password for the
                                 "postgres" user: choose one and WRITE IT DOWN.
                                 Keep port 5432. Stack Builder at the end: skip it.
  c) ClamAV (virus scanner) .... https://www.clamav.net/downloads
                                 (Windows, the x64 .msi file)

This PC must be 64-bit Windows 10 or 11, on an Intel or AMD processor.


2. COPY THIS FOLDER
-------------------
Copy the whole TWD-Windows-Test folder to the Desktop.
Do not put it inside C:\TWD-Test.


3. RUN SETUP (once)
-------------------
Double-click setup.bat.
  - It asks for the PostgreSQL "postgres" password from step 1b.
  - It takes about 5-10 minutes (unpacking, downloading virus signatures).
  - It ends with "Setup finished." If it says "SETUP STOPPED", read the reason,
    fix it, run cleanup.bat, then setup.bat again.
  - Windows Security may warn about a test virus at the end. That is expected:
    it is the harmless EICAR test text that proves the scanner works.

If Windows shows "Windows protected your PC", click "More info", then "Run anyway".


4. START THE SYSTEM (every time)
--------------------------------
Double-click start.bat (also copied to C:\TWD-Test).
  - A black window opens. Keep it open while using the system.
  - After a few seconds the browser opens http://localhost:3000.
    If it says it cannot connect, wait 10 seconds and refresh.
  - Sign in with the same username and password as on the Mac.
  - To stop: close the black window.

Things worth testing:
  - Sign in, sign out, wrong password once, sign in again.
  - Open a project, upload a PDF, a Word file, an Excel file and a photo.
  - Open each one in the viewer, and download it.
  - Try a file bigger than 20 MB, and a renamed .exe. Both should be refused.
  - Under User accounts, create a test user and sign in as them.

If something fails, take a photo/screenshot of the black window and the browser.


5. REMOVE EVERYTHING (after testing)
------------------------------------
Close the start.bat window, then double-click cleanup.bat and type DELETE.
It removes C:\TWD-Test and the "twd" database.
Then delete this folder too, and uninstall Node.js, PostgreSQL and ClamAV
in Settings > Apps if they are not wanted.


FORGOT THE PASSWORD?
--------------------
Open PowerShell in C:\TWD-Test\app and run:
    node scripts\accounts.mjs list
    node scripts\accounts.mjs issue-code --email <address> --purpose reset --actor <id of an Admin> --apply
Then open http://localhost:3000/reset-password and enter the code it prints.
