# google-workspace

## Description
Read this before the first Google Drive, Docs, Sheets or Slides connector call whenever the task creates or changes a Google file. Use this skill whenever the user wants to create or change a Google Doc, Sheet or Slides file in their Google Drive. Triggers include: a request that names Google Docs, Sheets, Slides or Drive and asks to make, edit, format, copy, rename, move or trash a file; a docs.google.com link with a request to change that file, even a one-line fix or suggested edits; and any follow-up change to a Google file from earlier in the chat, even 'change it' or 'add a tab'. Includes helper scripts for document positions, cell ranges and slide layout. However, if the user asks for a doc, deck or spreadsheet without naming Google, or gives a Google file only as source material for something new, use Claude's own output type instead. Do NOT use for read-only questions about a Google file, or for Word, Excel, PowerPoint or PDF files.

## Usage
When the user wants to work with Google Workspace:
1. Authenticate with Google if needed
2. Perform the requested operation on the Google file
3. Handle any conflicts or errors
4. Provide the updated file or confirmation

## Example
User: "Add a new slide to my presentation"
Skill: Creates a new slide in the specified Google Slides presentation, applies the correct layout, and saves the changes