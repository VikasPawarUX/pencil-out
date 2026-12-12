import AVFoundation
import Flutter
import UIKit

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  private let music = GameMusic()
  private let effects = SoundEffects()
  /// The slide's friction ticks: a soft, prepared generator so they land on time.
  private let slideHaptic = UIImpactFeedbackGenerator(style: .soft)

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    guard let registrar = engineBridge.pluginRegistry.registrar(forPlugin: "PencilOutMusic") else {
      return
    }
    let channel = FlutterMethodChannel(
      name: "com.vikaspawar.pencilout/music", binaryMessenger: registrar.messenger()
    )
    channel.setMethodCallHandler { [weak self] call, result in
      guard let music = self?.music, let effects = self?.effects else { result(nil); return }
      do {
        switch call.method {
        case "play": try music.play(source: (call.arguments as? FlutterStandardTypedData)?.data)
        case "pause": music.pause()
        case "volume": music.volume = (call.arguments as? NSNumber)?.floatValue ?? 1
        case "release": music.release()
        case "sfxLoad":
          let names = (call.arguments as? [String]) ?? []
          try music.prepareSession()
          effects.load(names.map { ($0, Self.assetPath("assets/original/sfx/\($0).wav")) })
        case "sfx":
          if let name = call.arguments as? String { effects.play(name) }
        case "sfxPause": effects.setActive(false)
        case "sfxResume": effects.setActive(true)
        case "haptic":
          let argument = (call.arguments as? String) ?? ""
          if argument.hasPrefix("tick:"), let level = Double(argument.dropFirst(5)) {
            self?.slideHaptic.impactOccurred(intensity: CGFloat(level))
            self?.slideHaptic.prepare()
          } else {
            Haptics.play(argument)
          }
        case "loadProgress":
          result(UserDefaults.standard.string(forKey: "pencilout.progress.v1"))
          return
        case "saveProgress":
          UserDefaults.standard.set(call.arguments as? String, forKey: "pencilout.progress.v1")
        default: result(FlutterMethodNotImplemented); return
        }
        result(nil)
      } catch {
        result(FlutterError(code: "music", message: error.localizedDescription, details: nil))
      }
    }
  }
}

extension AppDelegate {
  static func assetPath(_ asset: String) -> String? {
    let key = FlutterDartProject.lookupKey(forAsset: asset)
    return Bundle.main.path(forResource: key, ofType: nil)
  }
}

/// Polyphonic one-shot effects: every clip is decoded once, then played on a
/// free voice so overlapping sounds stack like the source's Web Audio graph.
/// The game's haptic vocabulary (`Haptic` in game_sounds.dart).
private enum Haptics {
  static let selection = UISelectionFeedbackGenerator()
  static let notification = UINotificationFeedbackGenerator()

  static func play(_ name: String) {
    switch name {
    case "selection": selection.selectionChanged()
    case "soft": UIImpactFeedbackGenerator(style: .soft).impactOccurred(intensity: 0.7)
    case "light": UIImpactFeedbackGenerator(style: .light).impactOccurred()
    case "rigid": UIImpactFeedbackGenerator(style: .rigid).impactOccurred()
    case "success": notification.notificationOccurred(.success)
    case "warning": notification.notificationOccurred(.warning)
    case "error": notification.notificationOccurred(.error)
    default: UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    }
  }
}

private final class SoundEffects {
  private let engine = AVAudioEngine()
  private var voices: [AVAudioPlayerNode] = []
  private var buffers: [String: AVAudioPCMBuffer] = [:]
  private var format: AVAudioFormat?
  private var next = 0
  private var active = true

  func load(_ clips: [(String, String?)]) {
    for (name, path) in clips where buffers[name] == nil {
      guard let path, let file = try? AVAudioFile(forReading: URL(fileURLWithPath: path)),
            let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat,
                                          frameCapacity: AVAudioFrameCount(file.length)) else { continue }
      do { try file.read(into: buffer) } catch { continue }
      buffers[name] = buffer
      format = format ?? file.processingFormat
    }
    guard voices.isEmpty, let format else { return }
    for _ in 0..<12 {
      let voice = AVAudioPlayerNode()
      engine.attach(voice)
      engine.connect(voice, to: engine.mainMixerNode, format: format)
      voices.append(voice)
    }
    try? engine.start()
  }

  func setActive(_ value: Bool) {
    active = value
    if value {
      if !engine.isRunning && !voices.isEmpty { try? engine.start() }
    } else {
      for voice in voices { voice.stop() }
      engine.pause()
    }
  }

  func play(_ name: String) {
    guard active, let buffer = buffers[name], !voices.isEmpty else { return }
    if !engine.isRunning { try? engine.start() }
    let voice = voices[next]
    next = (next + 1) % voices.count
    voice.stop()
    voice.scheduleBuffer(buffer, at: nil, options: [])
    voice.play()
  }
}

final class GameViewController: FlutterViewController {
  override var prefersStatusBarHidden: Bool { true }
}

private final class GameMusic {
  private let sampleRate = 44100.0
  private let loopStart = 1_781_640 // 40.4 seconds
  private let engine = AVAudioEngine()
  private let player = AVAudioPlayerNode()
  private var intro: AVAudioPCMBuffer?
  private var loop: AVAudioPCMBuffer?
  var volume: Float = 1 {
    didSet { player.volume = volume }
  }

  func prepareSession() throws {
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
    try session.setActive(true)
  }

  func play(source: Data?) throws {
    try prepareSession()
    if intro == nil {
      guard let source, let format = AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: 1) else {
        throw CocoaError(.fileNoSuchFile)
      }
      let frameCount = source.count / 2
      guard frameCount > loopStart else { throw CocoaError(.fileReadCorruptFile) }
      guard let intro = makeBuffer(source, from: 0, to: loopStart, format: format),
            let loop = makeBuffer(source, from: loopStart, to: frameCount, format: format) else {
        throw CocoaError(.fileReadUnknown)
      }
      self.intro = intro
      self.loop = loop
      engine.attach(player)
      engine.connect(player, to: engine.mainMixerNode, format: format)
      player.scheduleBuffer(intro)
      player.scheduleBuffer(loop, at: nil, options: [.loops])
    }
    if !engine.isRunning { try engine.start() }
    player.volume = volume
    if !player.isPlaying { player.play() }
  }

  private func makeBuffer(_ bytes: Data, from: Int, to: Int, format: AVAudioFormat) -> AVAudioPCMBuffer? {
    let length = AVAudioFrameCount(to - from)
    guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: length),
          let out = buffer.floatChannelData?[0] else { return nil }
    buffer.frameLength = length
    bytes.withUnsafeBytes { raw in
      for i in from..<to {
        let index = i * 2
        let encoded = UInt16(raw[index]) | (UInt16(raw[index + 1]) << 8)
        out[i - from] = Float(Int16(bitPattern: encoded)) / 32768
      }
    }
    return buffer
  }

  func pause() {
    if player.isPlaying { player.pause() }
  }

  func release() {
    guard intro != nil else { return }
    player.stop()
    engine.stop()
    engine.detach(player)
    intro = nil
    loop = nil
  }
}
