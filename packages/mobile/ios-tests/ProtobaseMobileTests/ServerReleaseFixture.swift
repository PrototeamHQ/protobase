import Foundation

/**
 * A release the server's own `composeRelease` (packages/server/src/mobile-release/release.ts) composed and signed, an
 * app's own: its `release.json` signs exactly `{"manifest","order","appId"}` in that key order, the manifest's entries
 * embedded, with a key made for this fixture, so the guard is proven against the server's bytes rather than against
 * these tests' copy of them.
 */
enum ServerReleaseFixture {
    static let publicKey = "-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA7t0VHY4oYZpND8T0WTxj\n9w26sBEeqRG9a/PpjB/OL2EHO7F9V1Oyu4KFat6bGlucWgMpaPLJYVUMXiUBog11\ncL6wu0UjtsLDSkcnMIR83+BEXW0cto5nR0CeVFP9v5yLZ+qUJVpQsMZFe9bgAyC7\np1E4CnxNAk2vIY9sAvJkOpQ+dtmFA+qRVU2yv20PPFSWVQDzdhrnQj/QHdibx7IE\nZ5LY+ErCfLIgqHxzNKNIynzWGtEAk8qKY1bC1XB1biUFr24sqJQhxbMJv+JPOf4V\n3U1msSVN9Pf6/Ulrdd4yAjj8AB7v8uHBIEcwdgLpDpdvE0qJgsLI/gYz6iPx+Wxi\nIQIDAQAB\n-----END PUBLIC KEY-----"
    static let bundleId = "952d886a5a230af3"
    static let appId = "net.protobase.fixture"
    static let order: [Int64] = [1800000000000, 0]
    /** Every file the release base serves for the release, `release.json` included, as base64. */
    static let files: [String: String] = [
        "index.html": "PCFkb2N0eXBlIGh0bWw+PHRpdGxlPmZpeHR1cmU8L3RpdGxlPgo=",
        "assets/app.js": "Y29uc29sZS5sb2coMSkK",
        "release.json": "eyJwYXlsb2FkIjoiN2IyMjZkNjE2ZTY5NjY2NTczNzQyMjNhNWI3YjIyNjg3MjY1NjYyMjNhMjI2MTczNzM2NTc0NzMyZjYxNzA3MDJlNmE3MzIyMmMyMjYzNjg2NTYzNmI3Mzc1NmQyMjNhMjIzMzM4MzczOTYxMzU2NDM5MzMzMDYxNjUzMTM5MzkzOTYyMzIzNzM4NjEzMzYxMzQzOTM4NjYzNzY0NjUzMzY2NjQzODMzNjI2MTM4NjQ2MTY1MzUzOTMzMzMzMDY2NjM2NjYxMzI2NDYyMzMzMTYzMzEzMDMzNjE2MzMyMzE2NDIyMmMyMjczNjk3YTY1NDk2ZTQyNzk3NDY1NzMyMjNhMzEzNTdkMmM3YjIyNjg3MjY1NjYyMjNhMjI2OTZlNjQ2NTc4MmU2ODc0NmQ2YzIyMmMyMjYzNjg2NTYzNmI3Mzc1NmQyMjNhMjIzODYzMzUzMDM1MzIzNjYxNjUzMDM2NjY2NTY2MzkzNzM1MzQzODYzMzc2NTM0MzUzMTY0MzMzNzM1MzA2MjMzMzIzODYzMzUzNTYzNjIzMDMxNjU2NDYzMzYzNzY2MzQzNzYxMzY2NDM4NjU2NDMwMzQ2MzY0MzEzNzY1MzMzNDIyMmMyMjczNjk3YTY1NDk2ZTQyNzk3NDY1NzMyMjNhMzMzODdkNWQyYzIyNmY3MjY0NjU3MjIyM2E1YjMxMzgzMDMwMzAzMDMwMzAzMDMwMzAzMDMwMmMzMDVkMmMyMjYxNzA3MDQ5NjQyMjNhMjI2ZTY1NzQyZTcwNzI2Zjc0NmY2MjYxNzM2NTJlNjY2OTc4NzQ3NTcyNjUyMjdkIiwic2lnbmF0dXJlIjoiYjIzOGNmY2Q2ZTFhZjg0YTQ1MDMyNzFlMmU1ZjFlZDUwZjQzMGY5NDg5YmIwODdmZmM2MGZiNTAxZjI2Y2E3OWI2ZDBjOGViNWM2N2IxNDFkMDk3OGU0YWE5ZmM2NzY5YWRkMjcwOTRmZGYwYzc5ZTZmMmU4N2U3NjdmNDQwZWI3ZjIyZWIwYjYxMmM3ZGZiYTZlYzEwMTc1NjgxN2MyNzA4YzEwMTliMzg0NGE3MjI1ZDhlMmU2MTBjNGEyMzM5ZDk5ZDg4NjI0OGVhYjU0OTA1NTQ3OTRiZDFkNTM4MDljM2M2MDUyNDA5NGNhNDNjY2ZlZDhjZTA4M2UxZmI4ODQwMjgzOTZjN2Y1MTJlNWZkNmM3YzhhYzljZmU5YjRmMGEyNzQwMTA4ZGZjMTM1YzE3ZmVmNzExMTI3NDhiNzAzZDQxZjA5ZjZjNjBiNGFhOGIzZGEyMmMwYmMxMmE3YzgyMDQzMzRlOTdlZmMwZmEwNDE4YzJmZDMxZjhlZTY5MDQ2ZGExYTk5MWI4YzQyYzBlNjE5ZjFmNTI1NjhlN2ZkZjQ5YTk1OTBjNWEwYmYwZTBiYTk2NDlmNWZlMDNjYjNmODVmYzVhNzliNjdmMTBmMDA1NGI2YjdmZDZmNGNiODY3NjQ1ZGIyNGNkYTA3MDhkNmY4NzVlZTFlNDdlNzEifQ==",
    ]

    static func file(_ href: String) -> Data {
        Data(base64Encoded: files[href]!)!
    }
}
