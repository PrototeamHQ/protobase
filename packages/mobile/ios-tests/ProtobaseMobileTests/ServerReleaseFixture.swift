import Foundation

/**
 * A release the server's own `composeRelease` (packages/server/src/mobile-release/release.ts) signed with a key made
 * for this fixture, so the guard is proven against the build's format rather than against these tests' copy of it.
 */
enum ServerReleaseFixture {
    static let publicKey = "-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEArUDAjZLjAXtw1FI3GneO\nKXJ8mkQ0HvBUNfE753QEAkFCM+pV5NGy0+vhfCTqdJmxMo1db3c4qWTeYh2CaGPD\nEoh70SMibEgJilI5WUHl+GOeNGaLcbsttua7NMDAq8aJTIj/9Pt60/EsoqWDly3a\n/Hw4wVw+zQhAkvShRTeFarEgLYLbNjc/qmEIih3Mm0IbhQFXuDyq1BQjxBZWaA4g\nrF2i2o6GQ/vCWZA09sLevjeftTM4mCs2UNlChQJ0hKfech6wG8aJi0vAzSSWEzYg\nrgISCdEx6mNlPFHMuHC8YjXClMWXW9lmjxRy7wd9AdIUVWFmqfNPax6qPHxcf3L8\n8wIDAQAB\n-----END PUBLIC KEY-----\n"
    static let bundleId = "8aec77e20dcb26a2"
    static let appId = "net.protobase.fixture"
    static let fingerprint = "0123456789abcdef"
    static let order: Int64 = 1800000000000
    /** The files of the release and its two metadata files, as base64. */
    static let files: [String: String] = [
        "index.html": "PCFkb2N0eXBlIGh0bWw+PHRpdGxlPmZpeHR1cmU8L3RpdGxlPgo=",
        "assets/app.js": "Y29uc29sZS5sb2coMSkK",
        "release.json": "ewogICJtYW5pZmVzdCI6IFsKICAgIHsKICAgICAgImhyZWYiOiAiYXNzZXRzL2FwcC5qcyIsCiAgICAgICJjaGVja3N1bSI6ICIzODc5YTVkOTMwYWUxOTk5YjI3OGEzYTQ5OGY3ZGUzZmQ4M2JhOGRhZTU5MzMwZmNmYTJkYjMxYzEwM2FjMjFkIiwKICAgICAgInNpemVJbkJ5dGVzIjogMTUKICAgIH0sCiAgICB7CiAgICAgICJocmVmIjogImluZGV4Lmh0bWwiLAogICAgICAiY2hlY2tzdW0iOiAiOGM1MDUyNmFlMDZmZWY5NzU0OGM3ZTQ1MWQzNzUwYjMyOGM1NWNiMDFlZGM2N2Y0N2E2ZDhlZDA0Y2QxN2UzNCIsCiAgICAgICJzaXplSW5CeXRlcyI6IDM4CiAgICB9CiAgXSwKICAib3JkZXIiOiAxODAwMDAwMDAwMDAwLAogICJhcHBJZCI6ICJuZXQucHJvdG9iYXNlLmZpeHR1cmUiLAogICJmaW5nZXJwcmludCI6ICIwMTIzNDU2Nzg5YWJjZGVmIgp9Cg==",
        "release.json.sig": "MjFiZmIxMjQ2ODVmOTczODNjNWZiYjgxMjQwNjE5ZDA0YTJiOWNhYTM4NjU3ZTU3OTcyYzhjMGZhZDJjM2ZiYmJhNDRhNzk0YjU5YTJiYjYyNjRkMTUwOWYwMTI1OGVhZDM1ODUxOTU1NDdmNDA0ZmU2MjkxMzU4MWM5ZTIwODM4MDIyMWE1NTY0ZTZhZDNkNGM4MzczMDA2N2Y0NmUzM2YyMzFlOGJlYTNjNTM4MWUwNjgzYWYwOGYzMmIxNGQ4OGQ4ZTU4NzBjOWEzMzNiMGU4MjQ0MDcxMGFjODgxN2RhMDEwYmVlMjFmYmRjNGMwNmI4ZTQ2NGU3ZjZlNTMzYmUwYTdlOTY4NGU4MDUyYWY2MjY0N2MwMWJiMzg0YzA1YTc0MDE1ODliM2JlNWJkNGI3YWQyMjliNzIxMjk2ZTQxYmE0NTE4MDk3MjcyMjc0NzA1NWM0MmNhNTUwNjZlZWFmNzhiYzU5NWVhNTJmNTY1YTg2ZWZhMWM1NjkxNWM3NjY4NGY3NGFmOTIyMWE3NzRkMjQwMWViMjIyYTFhYjJkMzg1YjAyMTE5ODZkNjk1YTQwMTJjY2I1NjQyZmY3OTFhZTgyMzk2NTMwYWU1YTdkN2IyYWY3YzM4ZjcwMjBlMTY2ZjhjYTY1ZGRiYWIzYzlmZTAxNmM2N2I4Mzg2YTg=",
    ]

    static func file(_ href: String) -> Data {
        Data(base64Encoded: files[href]!)!
    }
}
