# Protobase modules

This package holds the official Protobase app modules. Each module includes the TypeScript and SQL that developers can read or copy into their app with `protobase module eject`. It is released with the other `@protobase` packages, at the same version.

The chat module adds public and private channels, direct messages, search, threads, reactions, read positions and attachments. Add `chat()` to the app's `modules` array, then follow the settings reported by `protobase doctor`. Record the module SQL with `protobase migration` and apply it with `protobase migrate` before serving the app.

`contacts()` adds companies and people, `products()` a catalog, with `products({ stock: true })` the stock of it too, `staff()` the people who work for you, `equipment()` what is installed at your customers, `forms()` forms the business makes itself, and `financials({ quotes: true, orders: true, invoices: true })` quotes, orders and invoices with the links between them and the currencies, tax rates and number series they need. [Ready-made modules](https://docs.protobase.net/modules/) shows how to combine them and let customers read their own.
