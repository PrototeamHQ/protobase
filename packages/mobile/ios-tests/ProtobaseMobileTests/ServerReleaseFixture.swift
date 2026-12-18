import Foundation

/**
 * A release the server's own `composeRelease` (packages/server/src/mobile-release/release.ts) signed with a key made
 * for this fixture, so the guard is proven against the build's format rather than against these tests' copy of it.
 */
enum ServerReleaseFixture {
    static let publicKey = "-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAlE5Z4dBUeZECbUXrSnsV\nasQzNrWXnJ+7kMmbRg580fPzzVa2F2U8VSE37DgUVZjMC+V44n77h3eZYETV0TrO\nDoiqQXRW0/iTH52Fsm1YlZCsA9jNa7OS3yFfJEKl9WL/iZXf6OTzxhLNkXiog4NG\nMi8yK55EAnoY27EC8zYBmoZoP5fia6XO3hsMbZgGgzqdMMptpvnVEU08pPxUf04P\nxBmgdlmYOulXF7+HaAwaQA8mKtQSMdfYFC1aoAE8F6sPl73rsvB9yBFXZYWIQavY\n/juo/+k4JELYx4IMTX7YehH1SoPN4TslvUUHlUKiQFNT8S/c0NZmbQ4G78VtHMwE\nsQIDAQAB\n-----END PUBLIC KEY-----"
    static let bundleId = "e150ef49078c04ec"
    static let appId = "net.protobase.fixture"
    static let fingerprint = "0123456789abcdef"
    static let order: Int64 = 1800000000000
    /** Every file the origin serves for the release, its statement included, as base64. */
    static let files: [String: String] = [
        "index.html": "PCFkb2N0eXBlIGh0bWw+PHRpdGxlPmZpeHR1cmU8L3RpdGxlPgo=",
        "assets/app.js": "Y29uc29sZS5sb2coMSkK",
        "release.json": "eyJwYXlsb2FkIjoiN2IyMjZkNjE2ZTY5NjY2NTczNzQyMjNhNWI3YjIyNjg3MjY1NjYyMjNhMjI2MTczNzM2NTc0NzMyZjYxNzA3MDJlNmE3MzIyMmMyMjYzNjg2NTYzNmI3Mzc1NmQyMjNhMjIzMzM4MzczOTYxMzU2NDM5MzMzMDYxNjUzMTM5MzkzOTYyMzIzNzM4NjEzMzYxMzQzOTM4NjYzNzY0NjUzMzY2NjQzODMzNjI2MTM4NjQ2MTY1MzUzOTMzMzMzMDY2NjM2NjYxMzI2NDYyMzMzMTYzMzEzMDMzNjE2MzMyMzE2NDIyMmMyMjczNjk3YTY1NDk2ZTQyNzk3NDY1NzMyMjNhMzEzNTdkMmM3YjIyNjg3MjY1NjYyMjNhMjI2OTZlNjQ2NTc4MmU2ODc0NmQ2YzIyMmMyMjYzNjg2NTYzNmI3Mzc1NmQyMjNhMjIzODYzMzUzMDM1MzIzNjYxNjUzMDM2NjY2NTY2MzkzNzM1MzQzODYzMzc2NTM0MzUzMTY0MzMzNzM1MzA2MjMzMzIzODYzMzUzNTYzNjIzMDMxNjU2NDYzMzYzNzY2MzQzNzYxMzY2NDM4NjU2NDMwMzQ2MzY0MzEzNzY1MzMzNDIyMmMyMjczNjk3YTY1NDk2ZTQyNzk3NDY1NzMyMjNhMzMzODdkNWQyYzIyNmY3MjY0NjU3MjIyM2EzMTM4MzAzMDMwMzAzMDMwMzAzMDMwMzAzMDJjMjI2MTcwNzA0OTY0MjIzYTIyNmU2NTc0MmU3MDcyNmY3NDZmNjI2MTczNjUyZTY2Njk3ODc0NzU3MjY1MjIyYzIyNjY2OTZlNjc2NTcyNzA3MjY5NmU3NDIyM2EyMjMwMzEzMjMzMzQzNTM2MzczODM5NjE2MjYzNjQ2NTY2MjI3ZCIsInNpZ25hdHVyZSI6IjNmZDJjMzViMjQxZmZjNWU0MjFkOTUxZWUwZTViMmY5ZDRjZmI2NDgwOTdlMGYwMjU4MmZhOThiZDE1MjY4ZWZhY2E1YzUwMjMyYWRhOWRmNDI1NjliODhiOGE1Y2YxNDY2MTQyOGZlMDBjY2FjYWMyMDYzYmNiODllYzE3ZDY5ZjY3YzY2NzI3NGViNDU0YzM5YzUwNTE4ZDA4N2E5ZjM3ZGE5MjhjNTc1NzNkODQ0NmIwZjAzZTQ1NDIzNjE0NDhjMzMzYjY5NGE3MzQyOTgzMTI0ZjdlZWMzN2VlYzZhYWEyM2M1YmNiYTZkYTc2ZjFiNjU5OTQ1YzViNjA5ZGY1MTUyNGRkNmMwZTgwNGQzYjBkZGQ4YzJkZjhlZGUwM2ZiMGYyYWNiMjlkOTI2MmQ4OWRhYjVkNGVkNTMyZDhlNWFlNTU5MzlmOTZhZmU4OTczMGIyMGU1M2VjZDk3YTU0OGQ5NjM2YjMxZDdjNmIyODBkNTY0YTIzZDc1OTExMjEwYTYyY2IyNzBhNDZhN2Y5Y2M0OGFlZTdiZmY1ZWU4YzRkYjQxNDFlNWI2OWVjMTI3OTQ5N2MyZGExZTVjZDBjNTBhODM1OGE4ZjJlZjk5MTkzZGYyOWE3M2RmM2IwOWY5OGM5MWU5NTdlOWI4MWRkNGVmNThlYjk4MWNhZDkxIn0=",
    ]

    static func file(_ href: String) -> Data {
        Data(base64Encoded: files[href]!)!
    }
}
