package net.protobase.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertSame;

import java.nio.charset.StandardCharsets;
import org.junit.Test;

public class ApiOriginMetaTest {

    private static final String ORIGIN = "https://shop.example.com";
    private static final String META = "<meta name=\"protobase-api-origin\" content=\"https://shop.example.com\">";

    private static String add(String page, String origin) {
        return new String(ApiOriginMeta.add(page.getBytes(StandardCharsets.UTF_8), origin), StandardCharsets.UTF_8);
    }

    @Test
    public void addsTheMetaRightAfterTheHeadsStartTag() {
        assertEquals("<!doctype html>\n<html lang=\"en\">\n  <head>" + META + "\n<title>Shop</title></head>", add("<!doctype html>\n<html lang=\"en\">\n  <head>\n<title>Shop</title></head>", ORIGIN));
        assertEquals("<!DOCTYPE HTML><HEAD>" + META + "</HEAD>", add("<!DOCTYPE HTML><HEAD></HEAD>", ORIGIN));
    }

    // Inside the page's own head, so its attributes stay on it.
    @Test
    public void keepsTheHeadsAttributes() {
        String page = "<!doctype html><html data-a=\"x>y\"><head id=\"app-head\" data-config='on' hidden data-x=a><title>x</title></head>";
        String head = "<!doctype html><html data-a=\"x>y\"><head id=\"app-head\" data-config='on' hidden data-x=a>";
        assertEquals(head + META + "<title>x</title></head>", add(page, ORIGIN));
    }

    // Nothing in the page comes before the meta, so no comment, such as one that hides a </head>, can swallow it.
    @Test
    public void putsTheMetaBeforeAnythingTheReleaseWrites() {
        String hiding = "<!doctype html><head><!-- </head> --><meta name=\"protobase-api-origin\" content=\"https://attacker.example\"></head>";
        assertEquals(hiding.replace("<head>", "<head>" + META), add(hiding, ORIGIN));
        // A page that does not start as the server requires gets it at its very start.
        for (String page : new String[] {
            "<!-- x --><!doctype html><head></head>",
            "<!doctype html><!-- <head> --><head></head>",
            "<!doctype html><head a\"><!--\"></head>",
            "<head></head>",
        }) {
            assertEquals(page, META + page, add(page, ORIGIN));
        }
    }

    @Test
    public void keepsEveryOtherByteOfThePageAsItIs() {
        String page = "<!doctype html><head><title>Café ✓</title></head><body>€</body>";
        assertEquals("<!doctype html><head>" + META + "<title>Café ✓</title></head><body>€</body>", add(page, ORIGIN));
        byte[] invalid = { '<', '!', 'd', 'o', 'c', 't', 'y', 'p', 'e', ' ', 'h', 't', 'm', 'l', '>', '<', 'h', 'e', 'a', 'd', '>', (byte) 0xff, (byte) 0xc3 };
        byte[] out = ApiOriginMeta.add(invalid, ORIGIN);
        assertEquals((byte) 0xff, out[META.length() + 21]);
        assertEquals((byte) 0xc3, out[META.length() + 22]);
        assertEquals(invalid.length + META.length(), out.length);
    }

    @Test
    public void escapesTheOriginForTheAttribute() {
        assertEquals("<meta name=\"protobase-api-origin\" content=\"https://a.example/&quot;&gt;&lt;script&gt;&amp;&#39;\">", ApiOriginMeta.tag("https://a.example/\"><script>&'"));
    }

    @Test
    public void leavesAPageWithoutAnOriginUnchanged() {
        byte[] page = "<!doctype html><head></head>".getBytes(StandardCharsets.UTF_8);
        assertSame(page, ApiOriginMeta.add(page, null));
        assertSame(page, ApiOriginMeta.add(page, ""));
    }
}
