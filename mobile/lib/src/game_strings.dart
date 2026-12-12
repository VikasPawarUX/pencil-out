import 'dart:convert';
import 'dart:ui';

class GameStrings {
  const GameStrings._(this._catalog, this._languages, this.code);

  final Map<String, dynamic> _catalog;
  final List<({String code, String name})> _languages;
  final String code;

  List<({String code, String name})> get languages => _languages;
  String get languageName =>
      _languages.firstWhere((language) => language.code == code).name;
  Map<String, dynamic> get _localized => _catalog[code] as Map<String, dynamic>;
  Map<String, dynamic> get _english => _catalog['en'] as Map<String, dynamic>;

  GameStrings select(String language) => GameStrings._(
    _catalog,
    _languages,
    _catalog.containsKey(language) ? language : 'en',
  );

  factory GameStrings.decode(String data, Iterable<Locale> preferred) {
    final catalog = jsonDecode(data) as Map<String, dynamic>;
    final dictionaries = catalog['strings'] as Map<String, dynamic>;
    final languages = List<({String code, String name})>.unmodifiable(
      (catalog['languages'] as List).map(
        (language) => (
          code: language['code'] as String,
          name: language['name'] as String,
        ),
      ),
    );
    const aliases = {'nb': 'no', 'nn': 'no', 'in': 'id', 'tl': 'fil'};
    for (final locale in preferred) {
      final code = aliases[locale.languageCode] ?? locale.languageCode;
      if (dictionaries.containsKey(code)) {
        return GameStrings._(dictionaries, languages, code);
      }
    }
    return GameStrings._(dictionaries, languages, 'en');
  }

  String text(String key, [Map<String, Object> params = const {}]) =>
      ((_localized[key] ?? _english[key]) as String).replaceAllMapped(
        RegExp(r'\{(\w+)\}'),
        (match) => params[match[1]]?.toString() ?? match[0]!,
      );
}
