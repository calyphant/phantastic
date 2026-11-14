---
name: nav-links-to-pages-that-do-not-exist
description: clicking a menu, sidebar or footer link lands on the not-found page → the link list was written before the routes were built, and nothing checks that each link resolves
tags: frontend, nav, sidebar, menu, footer, 404, links, routes, e2e
---

# Navigation to pages that do not exist

## Symptom

A user clicks a link in the navigation and gets a 404. Sentry shows the click as the last breadcrumb and a reported exception.

## Root cause

The link list is data written ahead of the routes (a nav array, a command palette, a settings menu), and no test ties it to the route tree.

## Fix

- A test requests every link from every nav array and expects a status below 400.
- A link list lives in one module, so one test can read it.
- A new page is added to the nav in the same change that adds its route, and a removed page is removed from the nav in the same change.

## Where it recurs

Every list of links held as data: the sidebar, the account menu, breadcrumbs, the command palette, empty-state call-to-action buttons and links inside help copy.
