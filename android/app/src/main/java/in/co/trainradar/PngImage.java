package in.co.trainradar;

import java.util.Base64;

final class PngImage {
  private static final int MAX_BYTES = 20 * 1024 * 1024;
  private static final byte[] SIGNATURE = {(byte) 0x89, 'P', 'N', 'G', 13, 10, 26, 10};

  static byte[] decode(String name, String data) {
    if (name == null || !name.matches("[A-Za-z0-9][A-Za-z0-9_ -]{0,123}\\.png")) {
      throw new IllegalArgumentException("Invalid PNG file name");
    }
    if (data == null || data.length() > ((MAX_BYTES + 2) / 3) * 4) {
      throw new IllegalArgumentException("Missing or oversized PNG");
    }
    byte[] bytes = Base64.getDecoder().decode(data);
    if (bytes.length <= SIGNATURE.length || bytes.length > MAX_BYTES) {
      throw new IllegalArgumentException("Invalid PNG size");
    }
    for (int i = 0; i < SIGNATURE.length; i++) {
      if (bytes[i] != SIGNATURE[i]) throw new IllegalArgumentException("Invalid PNG signature");
    }
    return bytes;
  }
}
