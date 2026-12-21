"""CPU checks with synthetic inputs. Run with the engine interpreter and -B."""

import sys
import unittest
from pathlib import Path

import torch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "comfyui" / "core"))
import comfy.options

sys.argv = ["test", "--cpu"]
comfy.options.enable_args_parsing()
from comfy_extras.void_noise_warp import RaftOpticalFlow, _transport, get_noise_from_video
from comfy.ldm.raft.model import RAFT


class MotionNoise(unittest.TestCase):
    def setUp(self):
        torch.manual_seed(45)
        self.frames = torch.zeros(3, 32, 48, 3, dtype=torch.uint8)

    def test_stationary(self):
        result = get_noise_from_video(self.frames, lambda a, b: torch.zeros(2, 16, 24))
        self.assertEqual(result.shape, (3, 4, 6, 16))
        self.assertTrue(torch.equal(result[0], result[-1]))

    def test_translation(self):
        self.frames[1].fill_(127)
        self.frames[2].fill_(255)

        def backward(current, previous):
            self.assertGreater(current.mean().item(), previous.mean().item())
            flow = torch.zeros(2, 16, 24)
            flow[0] = -4
            return flow

        output = get_noise_from_video(self.frames, backward)
        self.assertTrue(torch.equal(output[0, :, :-2], output[2, :, 2:]))
        self.assertFalse(torch.equal(output[0, :, 0], output[1, :, 0]))

    def test_collision_and_disocclusion(self):
        noise = torch.randn(1, 3, 8192)
        flow = torch.tensor([[[0., -1., float("nan")]], [[0., 0., 0.]]])
        a, b, c = _transport(noise, flow)[0]
        torch.testing.assert_close((a + b) / 2**0.5, noise[0, 0])
        for v in (a, b, c):
            self.assertAlmostEqual(v.std().item(), 1., delta=.05)
        self.assertAlmostEqual((a * b).mean().item(), 0., delta=.05)
        self.assertAlmostEqual((a * c).mean().item(), 0., delta=.05)

    def test_invalid_frames(self):
        with self.assertRaises(ValueError):
            get_noise_from_video(self.frames[:0], None)
        with self.assertRaises(TypeError):
            get_noise_from_video(self.frames.float(), None)

    @torch.inference_mode()
    def test_video_nodes(self):
        from comfy.model_patcher import CoreModelPatcher
        from comfy_extras.nodes_void import VOIDWarpedNoise
        from comfy_extras.nodes_video_deflicker import VideoDeflicker

        cpu = torch.device("cpu")
        net = RAFT(device=cpu, dtype=torch.float32, operations=torch.nn).eval()
        patcher = CoreModelPatcher(net, load_device=cpu, offload_device=cpu)
        clip = torch.rand(5, 32, 48, 3)
        latent = VOIDWarpedNoise.execute(patcher, clip, 48, 32, 5, 2)[0]["samples"]
        self.assertEqual(latent.shape, (2, 16, 2, 4, 6))
        self.assertTrue(torch.isfinite(latent).all())
        result = VideoDeflicker.execute(patcher, clip, 1., "bidirectional", .1)[0]
        self.assertEqual(result.shape, clip.shape)
        self.assertTrue(torch.isfinite(result).all())

    def test_engine_model(self):
        # Random weights exercise RAFT's actual state and resize contracts.
        model = RAFT(device="cpu", dtype=torch.float32, operations=torch.nn).eval()
        estimate = RaftOpticalFlow(model)
        for width in (103, 103, 131):
            rgb = torch.rand(3, 80, width)
            flow = estimate(rgb, rgb)
            self.assertEqual(flow.shape, (2, 80, width))
            self.assertTrue(torch.isfinite(flow).all())


if __name__ == "__main__":
    unittest.main(argv=["test"])
