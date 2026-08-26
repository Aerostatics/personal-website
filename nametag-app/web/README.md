# Nametag Studio — hosted version

`nametag-studio.html` is the whole app as a single page, for running on
claude.ai instead of your own machine. Same customers, same tag composer,
same print queue as the Node app one directory up — different storage.

Published at:
https://claude.ai/code/artifact/1ab7045c-1538-4aac-a2e8-2f69cfdad68b

## How it stores data

There is no server and no SQLite file. The shop's data lives in the page
itself, in the `<script id="shop-data" type="application/json">` block. When
you change something, the page rewrites that block and publishes itself as a
new version, so the data survives a reload and reaches anyone the page is
shared with.

That means this file is a *starting point*, not the live data. The moment the
published page is used, its data moves ahead of this copy. To see what the
shop actually holds, open the published page.

## Two versions, two sets of data

This page and the Node app do not sync. Pick one as the book of record.

|                | Node app (`../`)            | This page                       |
| -------------- | --------------------------- | ------------------------------- |
| Runs on        | your machine                | claude.ai                       |
| Data lives in  | `data/nametags.db` (SQLite) | the published page              |
| Reachable from | localhost only              | any browser you're signed in on |
| Editing        | anyone who can reach it     | you, plus editors you share with |

## Editing this file

It is plain HTML, CSS and JS with no build step — open it in an editor and
change it. Republishing it to the URL above replaces the live page, so
publish a copy of the *current* published page rather than this file if the
shop already holds real data you want to keep.
