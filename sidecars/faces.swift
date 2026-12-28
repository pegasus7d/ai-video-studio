// Where the faces and the people are, by Apple's Vision, on the Mac itself: nothing is downloaded.
// stdin: {"video": path, "times": [seconds]}   stdout: [{"faces": [{"x", "w"}], "people": [...]}], in picture pixels, x the middle.
import AVFoundation
import Foundation
import Vision

struct Ask: Decodable { let video: String; let times: [Double] }
struct Box: Encodable { let x: Double; let w: Double }
struct Look: Encodable { let faces: [Box]; let people: [Box] }

func stop(_ why: String) -> Never { FileHandle.standardError.write(Data((why + "\n").utf8)); exit(1) }
guard let ask = try? JSONDecoder().decode(Ask.self, from: FileHandle.standardInput.readDataToEndOfFile()) else { stop("the question could not be read") }
let film = AVURLAsset(url: URL(fileURLWithPath: ask.video))
let frames = AVAssetImageGenerator(asset: film)
frames.appliesPreferredTrackTransform = true
frames.requestedTimeToleranceBefore = .zero
frames.requestedTimeToleranceAfter = .zero

var looks: [Look] = []
for t in ask.times {
  let at = CMTime(seconds: t, preferredTimescale: 90000)
  var picture: CGImage?
  let done = DispatchSemaphore(value: 0)
  frames.generateCGImageAsynchronously(for: at) { image, _, _ in picture = image; done.signal() }
  done.wait()
  guard let image = picture else { stop("no picture at \(t) s of \(ask.video)") }
  let faces = VNDetectFaceRectanglesRequest(), people = VNDetectHumanRectanglesRequest()
  people.upperBodyOnly = true
  do { try VNImageRequestHandler(cgImage: image).perform([faces, people]) } catch { stop("Vision: \(error)") }
  let wide = Double(image.width)
  func boxes(_ found: [VNDetectedObjectObservation]?, _ sure: Float) -> [Box] {
    (found ?? []).filter { $0.confidence >= sure }.map { Box(x: Double($0.boundingBox.midX) * wide, w: Double($0.boundingBox.width) * wide) }
  }
  looks.append(Look(faces: boxes(faces.results, 0.5), people: boxes(people.results, 0.65)))
}
print(String(decoding: try! JSONEncoder().encode(looks), as: UTF8.self))
