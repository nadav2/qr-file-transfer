import random
import struct
import numpy as np
from typing import List, Tuple, Iterator

class LubyTransformEncoder:
    """
    Luby Transform (LT) fountain code encoder implementation
    Compatible with the original lt-code library interface
    """
    
    def __init__(self, data: bytes, chunk_size: int):
        self.data = data
        self.chunk_size = chunk_size
        
        # Split data into source blocks
        self.source_blocks = []
        for i in range(0, len(data), chunk_size):
            block = data[i:i + chunk_size]
            # Pad last block if necessary
            if len(block) < chunk_size:
                block += b'\x00' * (chunk_size - len(block))
            self.source_blocks.append(block)
        
        self.num_blocks = len(self.source_blocks)
        self.block_size = chunk_size
        
    def ideal_soliton_distribution(self, k: int) -> List[float]:
        """Generate ideal soliton distribution probabilities"""
        probs = [0.0] * (k + 1)  # Index 0 unused, 1 to k
        probs[1] = 1.0 / k
        
        for i in range(2, k + 1):
            probs[i] = 1.0 / (i * (i - 1))
            
        return probs
    
    def robust_soliton_distribution(self, k: int, c: float = 0.1, delta: float = 0.5) -> List[float]:
        """Generate robust soliton distribution probabilities"""
        # Start with ideal soliton
        probs = self.ideal_soliton_distribution(k)
        
        # Add robust component
        R = c * np.log(k / delta) * np.sqrt(k)
        
        # Robust distribution
        robust_probs = [0.0] * (k + 1)
        
        for i in range(1, int(k / R) + 1):
            robust_probs[i] = R / (i * k)
            
        robust_probs[int(k / R)] = R * np.log(R / delta) / k
        
        # Combine ideal and robust
        for i in range(1, k + 1):
            probs[i] += robust_probs[i]
            
        # Normalize
        total = sum(probs[1:])
        for i in range(1, k + 1):
            probs[i] /= total
            
        return probs
    
    def sample_degree(self) -> int:
        """Sample degree from robust soliton distribution"""
        probs = self.robust_soliton_distribution(self.num_blocks)
        
        # Convert to cumulative distribution
        cumulative = [0.0]
        for i in range(1, len(probs)):
            cumulative.append(cumulative[-1] + probs[i])
            
        # Sample
        r = random.random()
        for i in range(1, len(cumulative)):
            if r <= cumulative[i]:
                return i
                
        return self.num_blocks  # Fallback
    
    def generate_block(self, seed: int) -> bytes:
        """Generate an encoded block with given seed"""
        random.seed(seed)
        
        # Sample degree
        degree = self.sample_degree()
        degree = min(degree, self.num_blocks)  # Cap at max blocks
        
        # Sample source block indices
        indices = random.sample(range(self.num_blocks), degree)
        
        # XOR the selected source blocks
        result = np.zeros(self.block_size, dtype=np.uint8)
        
        for idx in indices:
            block_data = np.frombuffer(self.source_blocks[idx], dtype=np.uint8)
            result ^= block_data
            
        # Create header with metadata
        header = struct.pack('>I', seed)  # 4-byte seed
        header += struct.pack('>H', degree)  # 2-byte degree
        header += struct.pack('>H', len(indices))  # 2-byte number of indices
        
        # Add indices (2 bytes each)
        for idx in sorted(indices):
            header += struct.pack('>H', idx)
            
        return header + result.tobytes()
    
    def __iter__(self) -> Iterator[bytes]:
        """Iterator interface compatible with lt.encode.encoder"""
        seed = 0
        while True:
            yield self.generate_block(seed)
            seed += 1


class LubyTransformDecoder:
    """
    Luby Transform (LT) fountain code decoder implementation
    Compatible with the original lt-code library interface
    """
    
    def __init__(self):
        self.received_blocks = {}  # seed -> (degree, indices, data)
        self.source_blocks = {}    # index -> data
        self.num_source_blocks = None
        self.block_size = None
        self.solved = False
        
    def add_block(self, encoded_block: bytes) -> bool:
        """Add an encoded block to the decoder"""
        try:
            # Parse header
            seed = struct.unpack('>I', encoded_block[0:4])[0]
            degree = struct.unpack('>H', encoded_block[4:6])[0]
            num_indices = struct.unpack('>H', encoded_block[6:8])[0]
            
            if degree != num_indices:
                return False
                
            # Parse indices
            indices = []
            offset = 8
            for i in range(num_indices):
                idx = struct.unpack('>H', encoded_block[offset:offset+2])[0]
                indices.append(idx)
                offset += 2
                
            # Extract data
            data = encoded_block[offset:]
            
            if self.block_size is None:
                self.block_size = len(data)
            elif len(data) != self.block_size:
                return False
                
            # Update num_source_blocks estimate
            max_idx = max(indices) if indices else 0
            if self.num_source_blocks is None or max_idx >= self.num_source_blocks:
                self.num_source_blocks = max_idx + 1
                
            # Store block
            self.received_blocks[seed] = (degree, indices, np.frombuffer(data, dtype=np.uint8))
            
            # Try to decode
            self._attempt_decode()
            
            return True
            
        except Exception as e:
            print(f"Error adding block: {e}")
            return False
    
    def _attempt_decode(self):
        """Attempt to decode using belief propagation"""
        if self.solved or self.num_source_blocks is None:
            return
            
        # Create working copies
        remaining_blocks = dict(self.received_blocks)
        solved_blocks = dict(self.source_blocks)
        
        changed = True
        while changed and not self.solved:
            changed = False
            
            # Look for degree-1 blocks (solvable)
            for seed, (degree, indices, data) in list(remaining_blocks.items()):
                # Remove already solved indices
                unsolved_indices = [idx for idx in indices if idx not in solved_blocks]
                
                if len(unsolved_indices) == 1:
                    # This is a degree-1 block, we can solve it
                    solve_idx = unsolved_indices[0]
                    
                    # XOR out all known blocks
                    result = data.copy()
                    for idx in indices:
                        if idx in solved_blocks:
                            result ^= solved_blocks[idx]
                    
                    # Store solution
                    solved_blocks[solve_idx] = result
                    self.source_blocks[solve_idx] = result
                    
                    # Remove this block
                    del remaining_blocks[seed]
                    changed = True
                    
            # Check if we've solved all blocks
            if len(solved_blocks) >= self.num_source_blocks:
                # Verify we have consecutive blocks from 0
                if all(i in solved_blocks for i in range(self.num_source_blocks)):
                    self.solved = True
                    
    def is_done(self) -> bool:
        """Check if decoding is complete"""
        return self.solved
    
    def get_decoded_data(self) -> bytes:
        """Get the decoded data"""
        if not self.solved:
            return None
            
        # Reconstruct original data
        result = b''
        for i in range(self.num_source_blocks):
            if i in self.source_blocks:
                # Convert numpy array to bytes
                block_data = self.source_blocks[i]
                if hasattr(block_data, 'tobytes'):
                    result += block_data.tobytes()
                else:
                    result += bytes(block_data)
            else:
                return None  # Missing block
                
        return result
    
    def get_progress(self) -> float:
        """Get decoding progress (0.0 to 1.0)"""
        if self.num_source_blocks is None or self.num_source_blocks == 0:
            return 0.0
            
        solved_count = len(self.source_blocks)
        if solved_count >= self.num_source_blocks:
            return 1.0
            
        # Logarithmic progress like in original implementation
        import math
        return math.log(solved_count + 1) / math.log(self.num_source_blocks + 1)


def block_from_bytes(data: bytes):
    """Create a block from bytes for compatibility with lt.decode API"""
    return data


class MockBlockGraph:
    """Mock block graph for compatibility"""
    def __init__(self, decoder):
        self.decoder = decoder
        
    @property
    def num_blocks(self):
        return self.decoder.num_source_blocks or 0
        
    @property 
    def eliminated(self):
        return list(self.decoder.source_blocks.keys())


class LtDecoder:
    """Main decoder class compatible with lt.decode.LtDecoder"""
    
    def __init__(self):
        self.fountain_decoder = LubyTransformDecoder()
        self.block_graph = MockBlockGraph(self.fountain_decoder)
        
    def consume_block(self, block_data: bytes):
        """Consume a block of encoded data"""
        self.fountain_decoder.add_block(block_data)
        
    def is_done(self) -> bool:
        """Check if decoding is complete"""
        return self.fountain_decoder.is_done()
        
    def bytes_dump(self) -> bytes:
        """Get the decoded bytes"""
        return self.fountain_decoder.get_decoded_data()


def encoder(file_obj, chunk_size: int) -> Iterator[bytes]:
    """
    Create an LT encoder compatible with lt.encode.encoder interface
    """
    data = file_obj.read()
    lt_encoder = LubyTransformEncoder(data, chunk_size)
    return lt_encoder