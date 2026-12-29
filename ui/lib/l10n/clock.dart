/// A time of day, 09:41: the same in every language.
String clockTime(int hour, int minute) => '${hour.toString().padLeft(2, '0')}:${minute.toString().padLeft(2, '0')}';
