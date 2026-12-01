# Deploy using GitHub and Cloudflare dashboards
1. Merge the app pull request. If Cloudflare watches a fork, sync its main branch.
2. Create a Cloudflare D1 database named fifa-auction. Open its Console and execute both statements in schema.sql (individually if needed).
3. In Workers & Pages create a **Pages** project, import the GitHub repository, select main, choose no framework, leave build command empty, set output directory to public and leave root at repository root.
4. Under Pages Settings / Bindings add a production D1 binding named DB pointing to the database. In Variables and Secrets add ADMIN_PASSWORD as an encrypted secret and enter your chosen setup password. Redeploy after applying settings.
5. Open Auction setup, add participants with distinct tournament clubs and login codes, designate an admin, and enter a separate viewer code. Import each auction club by its exact MSMC name. Inspect returned rosters. If MSMC is unavailable, the manual import accepts one JSON array per club with id, name, position, ovr, and optional MSMC stats and card URL.
6. Start the round from the designated participant login. Hold or raise tied bids and submit again. If all tied participants are at their ceilings, the auction stays tied under these house rules.
7. After the final round the auction admin can download an Excel-compatible CSV and plan transfers. Verify all source clubs, counts, and limits against your console. The planner orders direct moves and flags blocked moves; it does not suggest temporary player swaps. Undrafted players stay in place.
