package in.co.trainradar;

import static org.junit.Assert.*;
import java.util.Base64;
import org.junit.Test;

public class PngImageTest {
  private static final String PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

  @Test public void acceptCard() {
    assertArrayEquals(Base64.getDecoder().decode(PNG), PngImage.decode("TrainRadar-22691.png", PNG));
  }

  @Test public void rejectUnsafeNames() {
    for (String name : new String[]{null, "../a.png", "/a.png", "a\\b.png", ".png", "a.jpg", "a.png.exe"}) {
      assertThrows(IllegalArgumentException.class, () -> PngImage.decode(name, PNG));
    }
  }

  @Test public void rejectInvalidImages() {
    for (String data : new String[]{null, "!", "AAAA", "A" + PNG.substring(1), "A".repeat(28_000_000)}) {
      assertThrows(IllegalArgumentException.class, () -> PngImage.decode("card.png", data));
    }
  }
}
